"""DOI/title-only registry checks with bounded requests and explicit provenance."""

import asyncio
import hashlib
import json
import re
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from typing import Any
from urllib.parse import quote, urlparse

import httpx

from app.core.config import get_settings
from app.schemas.credibility import RegistryEvidence
from app.services.credibility_service import get_credibility_cache, token_set_ratio

PROVIDERS = ("Crossref", "OpenAlex", "Semantic Scholar", "OpenAIRE", "CORE")
# shortcut: pacing and circuit state are per worker; coordinate in Redis for multiple workers.
_next_request: dict[str, float] = {}
_cooldown: dict[str, float] = {}
_failures: dict[str, int] = {}
_locks: dict[str, asyncio.Lock] = {}


def clean_doi(value: Any) -> str | None:
    """Accept only DOI identifiers, never provider-supplied URLs as request targets."""
    if not isinstance(value, str):
        return None
    value = re.sub(
        r"^https?://(?:dx\.)?doi\.org/", "", value.strip(), flags=re.IGNORECASE
    )
    return value.lower() if re.fullmatch(r"10\.\d{4,9}/\S+", value) else None


def safe_url(value: Any) -> str | None:
    """Record links are display-only; reject active or credential-bearing URLs."""
    if not isinstance(value, str):
        return None
    parsed = urlparse(value)
    return (
        value
        if parsed.scheme == "https"
        and parsed.hostname
        and not parsed.username
        and not parsed.password
        else None
    )


def _list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else [value] if value else []


def _text(value: Any) -> str:
    if isinstance(value, dict):
        return _text(value.get("$", value.get("value", "")))
    if isinstance(value, list):
        return _text(value[0]) if value else ""
    return str(value) if value is not None else ""


def _number(value: Any) -> int | None:
    try:
        return max(0, int(value)) if value is not None else None
    except (ValueError, TypeError):
        return None


def parse_record(provider: str, item: dict[str, Any]) -> dict[str, Any]:
    """Keep metadata only; discard abstracts/full text and untrusted response extras."""
    if provider == "Crossref":
        date = item.get("published") or item.get("issued") or {}
        parts = date.get("date-parts") or []
        updates = _list(item.get("updated-by"))
        # update-to describes the current work as a notice, not the target as retracted.
        notices = _list(item.get("update-to"))
        types = [str(u.get("type", "")).lower() for u in updates if isinstance(u, dict)]
        return {
            "title": _text(item.get("title")),
            "doi": clean_doi(item.get("DOI")),
            "authors": [
                " ".join(filter(None, [a.get("given"), a.get("family")]))
                for a in item.get("author", [])
            ],
            "institutions": sorted(
                {
                    aff["name"]
                    for a in item.get("author", [])
                    for aff in a.get("affiliation", [])
                    if aff.get("name")
                }
            ),
            "year": _number(parts[0][0]) if parts and parts[0] else None,
            "publisher": item.get("publisher"),
            "venue": _text(item.get("container-title")),
            "record_url": safe_url(item.get("URL")),
            "citation_count": _number(item.get("is-referenced-by-count")),
            "retracted": any("retract" in t for t in types),
            "corrected": any("correct" in t or "errat" in t for t in types),
            "publication_updates": [
                f"{u.get('type', 'Update')}: {u.get('DOI', 'identifier unavailable')}"
                for u in updates
                if isinstance(u, dict)
            ]
            + [
                f"This record is an update notice ({u.get('type', 'update')}) for {u.get('DOI', 'another work')}"
                for u in notices
                if isinstance(u, dict)
            ],
        }
    if provider == "OpenAlex":
        source = (item.get("primary_location") or {}).get("source") or {}
        return {
            "title": item.get("display_name") or item.get("title") or "",
            "doi": clean_doi(item.get("doi")),
            "authors": [
                (a.get("author") or {}).get("display_name", "")
                for a in item.get("authorships", [])
            ],
            "institutions": sorted(
                {
                    inst["display_name"]
                    for a in item.get("authorships", [])
                    for inst in a.get("institutions", [])
                    if inst.get("display_name")
                }
            ),
            "year": _number(item.get("publication_year")),
            "venue": source.get("display_name"),
            "record_url": safe_url(item.get("id")),
            "citation_count": _number(item.get("cited_by_count")),
            "open_access": (item.get("open_access") or {}).get("is_oa"),
            "retracted": item.get("is_retracted") is True,
            "repositories": [
                s["display_name"]
                for loc in item.get("locations", [])
                if (s := loc.get("source") or {}).get("type") == "repository"
                and s.get("display_name")
            ],
        }
    if provider == "Semantic Scholar":
        return {
            "title": item.get("title") or "",
            "doi": clean_doi((item.get("externalIds") or {}).get("DOI")),
            "authors": [a.get("name", "") for a in item.get("authors", [])],
            "year": _number(item.get("year")),
            "venue": item.get("venue"),
            "record_url": safe_url(item.get("url")),
            "citation_count": _number(item.get("citationCount")),
            "influential_citation_count": _number(item.get("influentialCitationCount")),
            "open_access": item.get("isOpenAccess"),
        }
    if provider == "CORE":
        identifier = item.get("id")
        return {
            "title": item.get("title") or "",
            "doi": clean_doi(item.get("doi")),
            "authors": [
                _text(a.get("name")) if isinstance(a, dict) else _text(a)
                for a in item.get("authors", [])
            ],
            "year": _number(item.get("yearPublished", item.get("year_published"))),
            "publisher": _text(item.get("publisher")),
            "record_url": f"https://core.ac.uk/works/{identifier}"
            if str(identifier).isdigit()
            else None,
            "repositories": [
                _text(p.get("name")) if isinstance(p, dict) else _text(p)
                for p in item.get("dataProviders", item.get("data_providers", []))
            ],
        }
    # OpenAIRE Search API wraps its metadata in the OAF XML-to-JSON shape.
    result = item.get("metadata", {}).get("oaf:entity", {}).get("oaf:result", {})
    identifiers = _list(result.get("pid"))
    doi = next(
        (
            clean_doi(_text(p))
            for p in identifiers
            if isinstance(p, dict) and p.get("@classid") == "doi"
        ),
        None,
    )
    relations = _list((result.get("rels") or {}).get("rel"))
    metadata_sources = [
        _text(p.get("name") or p.get("@name"))
        for p in _list(result.get("collectedfrom"))
        if isinstance(p, dict)
    ]
    repositories = []
    for child in _list((result.get("children") or {}).get("result")):
        for instance in _list(child.get("instance")):
            host = (instance.get("hostedby") or {}).get("@name")
            if host and host != "Unknown Repository" and host not in repositories:
                repositories.append(host)
    resources = [
        f"{(r.get('to') or {}).get('@type', r.get('@type', 'Related record'))}{' (inferred)' if r.get('@inferred') else ''}: {_text(r.get('title') or r.get('name'))}"
        for r in relations
        if isinstance(r, dict) and (r.get("title") or r.get("name"))
    ]
    identifier = _text((item.get("header") or {}).get("dri:objIdentifier"))
    access = result.get("bestaccessright") or {}
    return {
        "title": _text(result.get("title")),
        "doi": doi,
        "authors": [_text(a) for a in _list(result.get("creator"))],
        "year": _number(_text(result.get("dateofacceptance"))[:4]),
        "publisher": _text(result.get("publisher")),
        "venue": _text(result.get("journal")),
        "record_url": f"https://explore.openaire.eu/search/result?id={quote(identifier, safe='')}"
        if identifier
        else None,
        "open_access": access.get("@classid") == "OPEN" if access else None,
        "repositories": list(filter(None, repositories)),
        "metadata_sources": list(filter(None, metadata_sources)),
        "related_resources": resources,
    }


def _request(
    provider: str, doi: str | None, title: str
) -> tuple[str, dict[str, Any], dict[str, str]]:
    settings = get_settings()
    headers = {
        "Accept": "application/json",
        "User-Agent": "ResearchAssistant/2.0 (academic metadata verification)",
    }
    params: dict[str, Any] = {}
    if provider == "Crossref":
        url = "https://api.crossref.org/works"
        if doi:
            url += "/" + quote(doi, safe="")
        else:
            params = {"query.title": title, "rows": 3}
    elif provider == "OpenAlex":
        url = "https://api.openalex.org/works"
        if doi:
            url += "/https://doi.org/" + quote(doi, safe="/")
        else:
            params = {"search": title, "per-page": 3}
        if settings.openalex_api_key:
            headers["Authorization"] = f"Bearer {settings.openalex_api_key}"
    elif provider == "Semantic Scholar":
        fields = "title,externalIds,authors,year,venue,url,citationCount,influentialCitationCount,isOpenAccess"
        url = "https://api.semanticscholar.org/graph/v1/paper/" + (
            "DOI:" + quote(doi, safe="") if doi else "search"
        )
        params = {"fields": fields}
        if not doi:
            params.update(query=title, limit=3)
        headers["x-api-key"] = settings.semantic_scholar_api_key
    elif provider == "OpenAIRE":
        url = "https://api.openaire.eu/search/researchProducts"
        params = {"doi" if doi else "title": doi or title, "format": "json", "size": 3}
    else:
        url = "https://api.core.ac.uk/v3/search/works/"
        # Quote a literal field value so a title cannot introduce search operators.
        params = {
            "q": f"{'doi' if doi else 'title'}:{json.dumps(doi or title)}",
            "limit": 3,
        }
        headers["Authorization"] = f"Bearer {settings.core_api_key}"
    return url, params, headers


async def lookup(
    provider: str, doi: str | None, title: str, client: httpx.AsyncClient
) -> tuple[list[dict[str, Any]], str]:
    """Cache successes/misses for one day; pace, retry once, and cool down failures."""
    key = (
        "registry:v2:"
        + hashlib.sha256(f"{provider}:{doi or title}".encode()).hexdigest()
    )
    cache = get_credibility_cache()
    cached = cache.get(key)
    if cached and time.time() < cached["expires"]:
        return cached["records"], cached["checked_at"]
    lock = _locks.setdefault(provider, asyncio.Lock())
    async with lock:
        if time.monotonic() < _cooldown.get(provider, 0):
            raise RuntimeError("Provider is temporarily cooling down")
        url, params, headers = _request(provider, doi, title)
        try:
            for attempt in range(2):
                await asyncio.sleep(
                    max(0, _next_request.get(provider, 0) - time.monotonic())
                )
                _next_request[provider] = time.monotonic() + 1.1
                try:
                    response = await client.get(
                        url,
                        params=params,
                        headers=headers,
                        timeout=5,
                        follow_redirects=False,
                    )
                except (httpx.TimeoutException, httpx.NetworkError):
                    if attempt == 0:
                        await asyncio.sleep(1)
                        continue
                    raise
                if response.status_code == 429:
                    retry = response.headers.get("Retry-After", "60")
                    try:
                        delay = float(retry)
                    except ValueError:
                        try:
                            delay = (
                                parsedate_to_datetime(retry) - datetime.now(UTC)
                            ).total_seconds()
                        except (ValueError, TypeError):
                            delay = 60
                    _cooldown[provider] = time.monotonic() + max(1, delay)
                    if attempt == 0 and delay <= 2:
                        await asyncio.sleep(max(1, delay))
                        continue
                    raise RuntimeError("Provider rate limit reached")
                if response.status_code >= 500 and attempt == 0:
                    await asyncio.sleep(1)
                    continue
                if response.status_code == 404:
                    data: dict[str, Any] = {}
                else:
                    response.raise_for_status()
                    data = response.json()
                if provider == "Crossref":
                    msg = data.get("message") or {}
                    items = [msg] if doi and msg else msg.get("items", [])
                elif provider == "OpenAlex":
                    items = [data] if doi and data else data.get("results", [])
                elif provider == "Semantic Scholar":
                    items = [data] if doi and data else data.get("data", [])
                elif provider == "OpenAIRE":
                    items = _list(
                        ((data.get("response") or {}).get("results") or {}).get(
                            "result"
                        )
                    )
                else:
                    items = data.get("results", [])
                records = [
                    parse_record(provider, item)
                    for item in items
                    if isinstance(item, dict)
                ]
                checked_at = datetime.now(UTC).isoformat()
                cache.set(
                    key,
                    {
                        "records": records,
                        "checked_at": checked_at,
                        "expires": time.time() + 86400,
                    },
                )
                _failures[provider] = 0
                return records, checked_at
        except (
            httpx.HTTPError,
            ValueError,
            TypeError,
            KeyError,
            AttributeError,
            RuntimeError,
        ):
            _failures[provider] = _failures.get(provider, 0) + 1
            if _failures[provider] >= 3:
                _cooldown[provider] = max(
                    _cooldown.get(provider, 0), time.monotonic() + 60
                )
            raise
    raise RuntimeError("Provider did not complete")


def assess(
    provider: str,
    candidates: list[dict[str, Any]],
    title: str,
    doi: str | None,
    authors: list[str],
    year: int | None,
    checked_at: str,
) -> RegistryEvidence:
    method = "doi" if doi else "title"
    if not candidates:
        return RegistryEvidence(
            provider=provider, status="not_found", checked_at=checked_at, method=method
        )  # type: ignore[arg-type]
    item = max(candidates, key=lambda r: token_set_ratio(title, r.get("title") or ""))
    similarity = token_set_ratio(title, item.get("title") or "") if title else 0
    warnings = []
    if similarity < 0.85:
        warnings.append("Title does not strongly agree with the document.")
    if doi and item.get("doi") and doi != item["doi"]:
        warnings.append("DOI differs from the document or confirmed identifier.")
    if year and item.get("year") and abs(year - item["year"]) > 1:
        warnings.append("Publication year differs by more than one year.")
    if authors and item.get("authors"):
        surnames = {
            re.sub(r"[^\w]", "", a.split()[-1]).casefold() for a in authors if a.split()
        }
        found = {
            re.sub(r"[^\w]", "", a.split()[-1]).casefold()
            for a in item["authors"]
            if a.split()
        }
        if surnames and found and not surnames.intersection(found):
            warnings.append("Author names do not agree.")
    if not doi and (
        len(title.split()) < 4
        or len(candidates) > 1
        and sum(
            token_set_ratio(title, r.get("title") or "") >= 0.85 for r in candidates
        )
        > 1
    ):
        warnings.append(
            "Title-only match is short or ambiguous; DOI confirmation needed."
        )
    return RegistryEvidence(
        provider=provider,
        status="conflict" if warnings else "matched",
        method=method,
        checked_at=checked_at,
        match_confidence=round(similarity, 3),
        warnings=warnings,
        **item,
    )  # type: ignore[arg-type]


async def verify_registries(
    title: str,
    doi: str | None,
    authors: list[str],
    year: int | None,
    client: httpx.AsyncClient,
    progress: Callable[[list[RegistryEvidence]], Awaitable[None]],
) -> list[RegistryEvidence]:
    """Priority checks with one bounded backfill pass for a discovered DOI."""
    settings = get_settings()
    results = [RegistryEvidence(provider=p) for p in PROVIDERS]  # type: ignore[arg-type]
    attempted: set[tuple[str, str]] = set()
    confirmed_doi = clean_doi(doi)

    async def check(index: int, identifier: str | None) -> None:
        nonlocal confirmed_doi
        provider = PROVIDERS[index]
        if (
            provider == "Semantic Scholar" and not settings.semantic_scholar_api_key
        ) or (provider == "CORE" and not settings.core_api_key):
            results[index] = RegistryEvidence(
                provider=provider,
                status="not_configured",
                message="Backend API key is not configured.",
            )  # type: ignore[arg-type]
            return
        key = (provider, identifier or title)
        if key in attempted:
            return
        attempted.add(key)
        if not identifier and not title:
            results[index] = RegistryEvidence(
                provider=provider,
                status="not_found",
                message="No title or DOI could be extracted.",
            )  # type: ignore[arg-type]
            return
        try:
            candidates, checked_at = await lookup(provider, identifier, title, client)
            previous = next((r for r in results if r.status == "matched"), None)
            result = assess(
                provider,
                candidates,
                title,
                identifier,
                authors or (previous.authors if previous else []),
                year or (previous.year if previous else None),
                checked_at,
            )
            results[index] = result
            if result.status == "matched" and result.doi and not confirmed_doi:
                confirmed_doi = result.doi
        except (
            httpx.HTTPError,
            ValueError,
            TypeError,
            KeyError,
            AttributeError,
            RuntimeError,
        ):
            results[index] = RegistryEvidence(
                provider=provider,
                status="unavailable",
                checked_at=datetime.now(UTC).isoformat(),
                method="doi" if identifier else "title",
                message="Registry unavailable, rate limited, or returned invalid data. Try again later.",
            )  # type: ignore[arg-type]

    for index in range(len(PROVIDERS)):
        await check(index, confirmed_doi)
        await progress(results)
    if confirmed_doi:
        for index, result in enumerate(results):
            if result.status in {"not_found", "conflict"} and result.method == "title":
                await check(index, confirmed_doi)
                await progress(results)
    return results


def identity_status(results: list[RegistryEvidence]) -> str:
    if any(r.status == "conflict" for r in results):
        return "conflicting"
    matches = [r for r in results if r.status == "matched"]
    dois = {r.doi for r in matches if r.doi}
    years = [r.year for r in matches if r.year]
    if len(dois) > 1 or years and max(years) - min(years) > 1:
        return "conflicting"
    return (
        "verified"
        if len(matches) >= 2 and len(dois) == 1
        else "partial"
        if matches
        else "not_verified"
    )


def presentation(results: list[RegistryEvidence]) -> tuple[str, str]:
    """Publication warnings take precedence over normal identity badges."""
    matched = [r for r in results if r.status == "matched"]
    if any(r.retracted for r in matched):
        return "Retraction warning", "warning"
    if any(r.corrected for r in matched):
        return "Correction recorded", "warning"
    status = identity_status(results)
    return {
        "verified": ("Verified identity", "success"),
        "partial": ("Partially verified", "neutral"),
        "conflicting": ("Conflicting metadata", "warning"),
        "not_verified": ("Not verified", "neutral"),
    }[status]
