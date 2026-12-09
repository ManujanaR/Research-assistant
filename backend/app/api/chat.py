import asyncio
import html
import json
import logging
import re
from typing import Annotated, Any

import openai
from chromadb.api import ClientAPI
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.dependencies import (
    get_chat_llm_client,
    get_chroma_client,
    get_current_user,
    get_embedding_function,
)
from app.db.session import get_db
from app.models.user import User
from app.schemas.chat import ChatRequest
from app.services.classifier import classify_and_rewrite
from app.services.generation_rate_limiter import generation_rate_limiter
from app.services.metadata_service import get_document_metadata
from app.services.ownership_service import is_owner
from app.services.qa import (
    EmbeddingDimensionMismatchError,
    EmbedFn,
    assemble_chat_messages,
    assemble_overview_messages,
    collection_exists,
    extract_sources,
    get_all_document_chunks,
    get_document_page_count,
    get_title_authors_abstract,
    rebuild_text_from_chroma,
    retrieve,
    retrieve_multi_section,
    stream_chat_response,
)
from app.services.research_agents import analyze_and_verify

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["chat"])


@router.post("/chat")
async def chat(
    request: ChatRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    chroma_client: Annotated[ClientAPI, Depends(get_chroma_client)],
    embed_fn: Annotated[EmbedFn, Depends(get_embedding_function)],
    llm_client: Annotated[Any, Depends(get_chat_llm_client)],
) -> StreamingResponse:
    """Stream grounded chat answers with SSE and source citations for an uploaded paper."""
    # Step 1: Pre-checks: Ownership check & collection check run first before any model call
    doc_hashes = request.document_hashes
    primary_hash = doc_hashes[0]
    if any(not is_owner(doc_hash, current_user.id, db=db) for doc_hash in doc_hashes):
        raise HTTPException(
            status_code=404,
            detail="Document not found. Upload the PDF first.",
        )

    if any(
        not collection_exists(doc_hash, client=chroma_client) for doc_hash in doc_hashes
    ):
        raise HTTPException(
            status_code=404,
            detail="Document not found. Upload the PDF first.",
        )

    settings = get_settings()
    if not generation_rate_limiter.allow(
        current_user.id, settings.generation_rate_limit_per_minute
    ):
        raise HTTPException(
            status_code=429,
            detail="Generation rate limit exceeded. Try again in a minute.",
        )

    # Step 2: Resolve document metadata
    meta = get_document_metadata(primary_hash, db=db)
    metadata_dict: dict[str, Any] = {
        "title": meta.title if meta else None,
        "authors": meta.authors if meta else None,
        "detected_publisher": meta.detected_publisher if meta else None,
        "detected_venue": meta.detected_venue if meta else None,
        "publication_year": meta.publication_year if meta else None,
    }

    if not metadata_dict["title"] or not metadata_dict["authors"]:
        from app.core.dependencies import get_summary_cache

        cache = get_summary_cache()
        cached_summary = cache.get(primary_hash)
        if cached_summary and isinstance(cached_summary, dict):
            header_info = cached_summary.get("header")
            if isinstance(header_info, dict):
                if not metadata_dict["title"] and header_info.get("title"):
                    metadata_dict["title"] = header_info.get("title")
                if not metadata_dict["authors"] and header_info.get("authors"):
                    metadata_dict["authors"] = header_info.get("authors")
            elif "title_authors_abstract" in cached_summary:
                parts = str(cached_summary["title_authors_abstract"]).split(" - ", 1)
                if not metadata_dict["title"] and len(parts) > 0:
                    metadata_dict["title"] = parts[0].strip()
                if not metadata_dict["authors"] and len(parts) > 1:
                    metadata_dict["authors"] = parts[1].split("\n")[0].strip()

        if not metadata_dict["title"]:
            summary_header = get_title_authors_abstract(primary_hash)
            if summary_header:
                metadata_dict["title"] = summary_header

        if metadata_dict["title"] or metadata_dict["authors"]:
            try:
                from app.services.metadata_service import (
                    HeaderMetadata,
                    save_document_metadata,
                )

                save_document_metadata(
                    doc_hash=primary_hash,
                    metadata=HeaderMetadata(),
                    title=metadata_dict.get("title"),
                    authors=metadata_dict.get("authors"),
                    db=db,
                )
            except Exception as exc:  # noqa: BLE001
                logger.debug("Silently ignored metadata sync failure: %s", exc)

    # Step 3: Single structured classifier and query rewriter call
    document_metadata: list[dict[str, Any]] = []
    for doc_hash in doc_hashes:
        document_meta = get_document_metadata(doc_hash, db=db)
        document_metadata.append(
            {
                "doc_hash": doc_hash,
                "title": document_meta.title
                if document_meta
                else get_title_authors_abstract(doc_hash),
                "authors": document_meta.authors if document_meta else None,
                "detected_publisher": document_meta.detected_publisher
                if document_meta
                else None,
                "detected_venue": document_meta.detected_venue
                if document_meta
                else None,
                "publication_year": document_meta.publication_year
                if document_meta
                else None,
            }
        )
    if len(document_metadata) > 1:
        metadata_dict = {"documents": document_metadata}

    scope = "\n".join(
        str(item.get("title") or "") for item in document_metadata
    ) or get_title_authors_abstract(primary_hash)
    if not scope:
        t = metadata_dict.get("title") or ""
        a = metadata_dict.get("authors") or ""
        if t or a:
            scope = f"{t} by {a}".strip()
    scope = (scope or "").strip()[:1000]

    classification = await classify_and_rewrite(
        message=request.message,
        history=request.history,
        client=llm_client,
        scope=scope,
        web_search=request.web_search,
    )

    # Step 4: Intent routing
    if (
        classification.intent == "document_overview"
        and len(doc_hashes) == 1
        and not request.web_search
    ):
        page_count = get_document_page_count(primary_hash, client=chroma_client)
        if page_count > 30:
            overview_text = get_title_authors_abstract(primary_hash)
            if not overview_text:
                overview_text = (
                    rebuild_text_from_chroma(primary_hash, client=chroma_client) or ""
                )
        else:
            overview_text = rebuild_text_from_chroma(
                primary_hash, client=chroma_client
            ) or get_title_authors_abstract(primary_hash)

        messages = assemble_overview_messages(
            message=request.message,
            history=request.history,
            context_text=overview_text,
            persona=request.persona,
        )
        return StreamingResponse(
            stream_chat_response(
                messages=messages,
                sources=[],
                client=llm_client,
                question=request.message,
            ),
            media_type="text/event-stream",
        )

    # Conversational turns, check-ins, or out-of-scope queries:
    # Always pass metadata and empty chunks into the unified generation call without vector retrieval
    if classification.intent in ("chat", "outside_paper"):
        messages = assemble_chat_messages(
            question=request.message,
            history=request.history,
            chunks=[],
            metadata=metadata_dict,
            persona=request.persona,
        )
        return StreamingResponse(
            stream_chat_response(
                messages=messages,
                sources=[],
                client=llm_client,
                question=request.message,
            ),
            media_type="text/event-stream",
        )

    # Step 5: Intent is "document_question" -> retrieve relevant chunks
    search_query = classification.query.strip() or request.message

    try:
        page_count = get_document_page_count(primary_hash, client=chroma_client)
        short_author_document = (
            request.persona == "author" and len(doc_hashes) == 1 and page_count <= 30
        )
        if short_author_document:
            chunks = await get_all_document_chunks(primary_hash, client=chroma_client)
        elif len(doc_hashes) > 1:

            async def retrieve_document(doc_hash: str) -> list[Any]:
                if classification.is_comparative or request.persona == "author":
                    targets = [search_query]
                    if request.persona == "author":
                        targets.extend(
                            [
                                "limitations",
                                "threats to validity",
                                "discussion",
                                "conclusion",
                                "future work",
                            ]
                        )
                    return await retrieve_multi_section(
                        doc_hash=doc_hash,
                        targets=targets,
                        embed_fn=embed_fn,
                        client=chroma_client,
                        top_k=2,
                    )
                return await retrieve(
                    doc_hash=doc_hash,
                    query=search_query,
                    embed_fn=embed_fn,
                    top_k=3,
                    client=chroma_client,
                )

            per_document_chunks = await asyncio.gather(
                *(retrieve_document(doc_hash) for doc_hash in doc_hashes)
            )
            title_by_hash = {
                str(item["doc_hash"]): str(item.get("title") or item["doc_hash"][:8])[
                    :500
                ]
                for item in document_metadata
            }
            chunks = []
            for doc_hash, retrieved_chunks in zip(
                doc_hashes, per_document_chunks, strict=True
            ):
                for chunk in retrieved_chunks:
                    chunk.doc_hash = doc_hash
                    chunk.document_title = title_by_hash[doc_hash]
                    chunks.append(chunk)
        elif request.persona == "author":
            chunks = await retrieve_multi_section(
                doc_hash=primary_hash,
                targets=[
                    search_query,
                    "limitations",
                    "threats to validity",
                    "discussion",
                    "conclusion",
                    "future work",
                ],
                embed_fn=embed_fn,
                client=chroma_client,
                top_k=3,
            )
        elif classification.is_comparative:
            targets = [
                str(t).strip()
                for t in (classification.comparison_targets or [])
                if t and str(t).strip()
            ]
            if not targets:
                query_source = (classification.query or "").strip() or request.message
                parts = re.split(
                    r"\s+(?:and|vs\.?)\s+|,\s*", query_source, flags=re.IGNORECASE
                )
                cleaned = [
                    re.sub(
                        r"^(?:compare|contrast|evaluate|check)\s+(?:the\s+)?",
                        "",
                        p.strip(),
                        flags=re.IGNORECASE,
                    ).strip()
                    for p in parts
                    if p.strip()
                ]
                targets = [
                    re.sub(r"^the\s+", "", c, flags=re.IGNORECASE).strip()
                    for c in cleaned
                    if c
                ]
            chunks = await retrieve_multi_section(
                doc_hash=primary_hash,
                targets=targets,
                embed_fn=embed_fn,
                client=chroma_client,
                top_k=3,
            )
        else:
            chunks = await retrieve(
                doc_hash=primary_hash,
                query=search_query,
                embed_fn=embed_fn,
                top_k=5,
                client=chroma_client,
            )
    except EmbeddingDimensionMismatchError as exc:
        raise HTTPException(
            status_code=409,
            detail="The document index was built with a different embedding model. Re-upload the paper to rebuild it.",
        ) from exc
    except openai.AuthenticationError as exc:
        logger.warning(
            "AI provider AuthenticationError during chat retrieval: status %s",
            getattr(exc, "status_code", 401),
        )
        raise HTTPException(
            status_code=503,
            detail="AI provider authentication failed.",
        ) from exc
    except openai.RateLimitError as exc:
        logger.warning(
            "AI provider RateLimitError during chat retrieval: status %s",
            getattr(exc, "status_code", 429),
        )
        raise HTTPException(
            status_code=503,
            detail="AI provider rate limit exceeded.",
        ) from exc
    except (openai.APIConnectionError, openai.APITimeoutError) as exc:
        logger.warning(
            "AI provider connection/timeout error during chat retrieval: %s",
            type(exc).__name__,
        )
        raise HTTPException(
            status_code=503,
            detail="AI provider connection or timeout error.",
        ) from exc
    except openai.APIStatusError as exc:
        logger.warning(
            "AI provider APIStatusError during chat retrieval: status %s",
            exc.status_code,
        )
        raise HTTPException(
            status_code=502,
            detail=f"The AI provider returned an error (status {exc.status_code}). Check MODEL_NAME and EMBEDDING_MODEL in backend/.env.",
        ) from exc

    if len(doc_hashes) == 1:
        title = str(document_metadata[0].get("title") or primary_hash[:8])[:500]
        for chunk in chunks:
            chunk.doc_hash = primary_hash
            chunk.document_title = title
    relevant_chunks = [
        c for c in chunks if c.distance <= settings.citation_max_distance
    ]
    max_relevant = (
        6 if classification.is_comparative or request.persona == "author" else 3
    )
    if len(doc_hashes) > 1:
        max_relevant = min(
            12,
            len(doc_hashes)
            * (
                3 if classification.is_comparative or request.persona == "author" else 2
            ),
        )
    sorted_relevant = sorted(relevant_chunks, key=lambda c: c.distance)
    if len(doc_hashes) > 1 and classification.is_comparative:
        first_per_document: list[Any] = []
        seen_documents: set[str] = set()
        for chunk in sorted_relevant:
            if chunk.doc_hash not in seen_documents:
                seen_documents.add(chunk.doc_hash)
                first_per_document.append(chunk)
        sorted_relevant = first_per_document + [
            chunk for chunk in sorted_relevant if chunk not in first_per_document
        ]
    context_chunks = (
        sorted_relevant if short_author_document else sorted_relevant[:max_relevant]
    )

    sources = extract_sources(
        context_chunks, question=request.message, max_sources=max_relevant
    )
    verified_analysis = ""
    if classification.is_comparative or len(doc_hashes) > 1:
        verified_analysis = await analyze_and_verify(
            question=request.message,
            chunks=context_chunks,
            client=llm_client,
        )
    messages = assemble_chat_messages(
        question=request.message,
        history=request.history,
        chunks=context_chunks,
        metadata=metadata_dict,
        persona=request.persona,
        verified_analysis=verified_analysis,
    )

    web_sources = None
    if request.web_search:
        from app.services.web_search import (
            WEB_ENHANCEMENT_INSTRUCTIONS,
            WEB_FALLBACK,
            build_web_query,
            search_web,
        )

        web_text, web_sources = WEB_FALLBACK, []
        if settings.web_search_enabled:
            query = build_web_query(
                classification.query.strip() or request.message,
                [
                    meta.title
                    for doc_hash in doc_hashes
                    if (meta := get_document_metadata(doc_hash, db=db)) and meta.title
                ],
            )
            web_text, web_sources = await search_web(query, llm_client)
        messages.insert(1, {"role": "system", "content": WEB_ENHANCEMENT_INSTRUCTIONS})
        messages[-1]["content"] += (
            "\n\n<WEB_EVIDENCE>\n"
            + html.escape(
                json.dumps(
                    {
                        "text": web_text,
                        "sources": [source.model_dump() for source in web_sources],
                    },
                    ensure_ascii=False,
                ),
                quote=False,
            )
            + "\n</WEB_EVIDENCE>"
        )

    return StreamingResponse(
        stream_chat_response(
            messages=messages,
            sources=sources,
            client=llm_client,
            question=request.message,
            max_sources=max_relevant,
            verification_chunks=context_chunks,
            web_sources=web_sources,
        ),
        media_type="text/event-stream",
    )
