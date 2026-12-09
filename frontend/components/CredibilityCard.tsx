"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import {
  CredibilityResponse,
  getDocumentCredibility,
} from "@/lib/api";

export interface CredibilityCardProps {
  docHash?: string | null;
}

const POLLING_INTERVAL_MS = 2000;
const POLLING_TIMEOUT_MS = 180000;

function metadataText(value: string): string {
  if (typeof document === "undefined") return value;
  const decoder = document.createElement("textarea");
  // Escape markup before decoding entities; React still renders the result as text.
  decoder.innerHTML = value.replace(/</g, "&lt;");
  return decoder.value;
}

function checkedDate(value: string | null | undefined, withTime = false): string {
  const date = new Date(value ?? "");
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return withTime
    ? date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : date.toLocaleDateString(undefined, { dateStyle: "medium" });
}

export function CredibilityCard({ docHash }: CredibilityCardProps) {
  const [data, setData] = useState<CredibilityResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isTimeout, setIsTimeout] = useState<boolean>(false);
  const [hasError, setHasError] = useState<boolean>(false);

  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!docHash) {
      setData(null);
      setIsLoading(false);
      setIsTimeout(false);
      setHasError(false);
      return;
    }

    setIsLoading(true);
    setIsTimeout(false);
    setHasError(false);
    setData(null);

    let cancelled = false;
    let fetching = false;
    // Bound polling while allowing sequential registry checks to finish.
    timeoutRef.current = setTimeout(() => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      setIsLoading(false);
      setIsTimeout(true);
    }, POLLING_TIMEOUT_MS);

    const fetchStatus = async () => {
      if (cancelled || fetching) return;
      fetching = true;
      try {
        const res = await getDocumentCredibility(docHash);
        if (cancelled) return;
        setData(res);

        if (res.status === "completed" || res.status === "failed") {
          if (intervalRef.current) clearInterval(intervalRef.current);
          if (timeoutRef.current) clearTimeout(timeoutRef.current);
          setIsLoading(false);
          setIsTimeout(false);
        }
      } catch {
        if (cancelled) return;
        // In case of network errors during poll, fail gracefully
        if (intervalRef.current) clearInterval(intervalRef.current);
        if (timeoutRef.current) clearTimeout(timeoutRef.current);
        setIsLoading(false);
        setHasError(true);
      } finally {
        fetching = false;
      }
    };

    fetchStatus();
    intervalRef.current = setInterval(fetchStatus, POLLING_INTERVAL_MS);

    return () => {
      cancelled = true;
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, [docHash]);

  // Empty state: completely hidden when no document uploaded
  if (!docHash) {
    return null;
  }

  // Timeout or Error State
  if ((isTimeout || hasError || data?.status === "failed") && !data?.signals.providers?.length) {
    return (
      <div
        data-testid="credibility-card-error"
        className="bg-surface-elevated border border-border-subtle rounded-2xl p-4 text-xs text-text-secondary space-y-2 transition-colors"
      >
        <div className="flex items-center gap-2 text-text-muted">
          <AlertCircle className="w-4 h-4 text-amber-500" />
          <span className="font-semibold text-text-primary">
            Analysis unavailable
          </span>
        </div>
        <p className="text-[11px] text-text-muted">
          {isTimeout
            ? "Some registry checks did not finish in time. Document remains fully usable for Q&A and summary."
            : "Could not retrieve credibility signals at this time."}
        </p>
      </div>
    );
  }

  // Processing State (Skeleton / Spinner)
  if (!data || (data.status === "processing" && !data.signals.providers?.length)) {
    return (
      <div
        data-testid="credibility-card-processing"
        className="bg-surface-elevated border border-border-subtle rounded-2xl p-4 space-y-3 transition-colors animate-pulse"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Loader2 className="w-4 h-4 text-blue-500 animate-spin" />
            <span className="text-xs font-semibold text-text-primary">
              Analyzing publication signals...
            </span>
          </div>
        </div>
        <div className="space-y-2 pt-1">
          <div className="h-3 bg-surface-pill rounded-md w-3/4" />
          <div className="h-3 bg-surface-pill rounded-md w-1/2" />
          <div className="h-3 bg-surface-pill rounded-md w-2/3" />
        </div>
      </div>
    );
  }

  const { signals, badge_label, badge_variant } = data;
  const providers = signals.providers ?? [];
  const matched = providers.filter(p => p.status === "matched");
  const refs = signals.reference_count_estimated ?? signals.estimated_references ?? 0;
  const sections = signals.structure_sections_found ?? 0;
  const citations = matched.filter(p => p.citation_count != null);
  const citationDates = citations.map(p => checkedDate(p.checked_at));
  const sharedCitationDate = citationDates.length > 0 &&
    citationDates.every(date => date === citationDates[0] && date !== "Date unavailable")
    ? citationDates[0] : null;
  const hasAffiliation = signals.author_academic_affiliation ?? signals.has_academic_affiliation;
  const labels = {
    pending: "Pending", matched: "Matched", not_found: "Not found",
    conflict: "Conflicting metadata", unavailable: "Unavailable", not_configured: "Not configured",
  };
  const safeLink = (url: string | null | undefined) => {
    try { const parsed = new URL(url ?? ""); return parsed.protocol === "https:" && !parsed.username && !parsed.password ? url : undefined; }
    catch { return undefined; }
  };
  return (
    <section data-testid="credibility-card" aria-label="Publication signals"
      className="min-w-0 rounded-2xl border border-border-subtle bg-surface-elevated p-4 text-xs leading-relaxed text-text-secondary [overflow-wrap:anywhere]">
      <header className="space-y-2.5 pb-4">
        <h3 className="text-sm font-semibold text-text-primary">Publication signals</h3>
        <span data-testid="credibility-badge" className={`inline-flex max-w-full rounded-lg border px-2.5 py-1 font-medium ${badge_variant === "warning" ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400" : badge_variant === "success" ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "border-border-subtle bg-surface-pill text-text-secondary"}`}>
          {providers.length ? badge_label === "Verified identity" ? "Identity verified" : badge_label : "Legacy results — upload again to refresh"}
        </span>
      </header>
      {isLoading && <p role="status">Checking remaining registries…</p>}
      {(isTimeout || hasError || data.status === "failed") && <p role="status">Some checks could not finish. Available evidence is shown below.</p>}
      {providers.some(p => p.warnings.length || p.status === "matched" && (p.retracted || p.corrected)) && (
        <div role="note" aria-label="Publication warnings" className="mb-4 space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-800 dark:text-amber-300">
          <p className="font-semibold">Publication warnings</p>
          {providers.map(p => <React.Fragment key={p.provider}>
            {p.status === "matched" && p.retracted && <p>{p.provider}: Retraction recorded — review the registry notice.</p>}
            {p.status === "matched" && p.corrected && <p>{p.provider}: Correction recorded — review the update.</p>}
            {p.warnings.map(w => <p key={w}>{p.provider}: {metadataText(w)}</p>)}
          </React.Fragment>)}
        </div>
      )}

      <div className="divide-y divide-border-subtle border-t border-border-subtle">
        <div className="space-y-1.5 py-4">
          <h4 className="font-semibold text-text-primary">Publication</h4>
          <p>{metadataText(signals.matched_venue || "Venue not verified")}</p>
        </div>

        <div className="space-y-2.5 py-4">
          <h4 className="font-semibold text-text-primary">Citations</h4>
          {citations.length ? <>
            <dl className="space-y-2">
              {citations.map(p => <div key={p.provider}>
                <div className="flex items-baseline justify-between gap-3">
                  <dt>{p.provider}</dt>
                  <dd className="text-sm font-semibold tabular-nums text-text-primary">{p.citation_count?.toLocaleString()}</dd>
                </div>
                {p.influential_citation_count != null && <p className="text-[11px] text-text-secondary">{p.influential_citation_count.toLocaleString()} influential citations</p>}
                {!sharedCitationDate && <p className="text-[11px] text-text-secondary">Checked: {checkedDate(p.checked_at)}</p>}
              </div>)}
            </dl>
            {sharedCitationDate && <p className="text-[11px] text-text-secondary">Checked: {sharedCitationDate}</p>}
            {citations.length > 1 && <p className="text-[11px] text-text-secondary">Counts vary by registry and are not added together.</p>}
          </> : <p>Citation data not verified</p>}
        </div>

        <div className="space-y-2.5 py-4">
          <h4 className="font-semibold text-text-primary">Reporting checks</h4>
          <dl className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-3">
              <dt>References</dt>
              <dd data-testid="ref-count-text" className="shrink-0 font-medium tabular-nums text-text-primary">Approximately {refs}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt>Core sections detected</dt>
              <dd data-testid="section-count-text" className="shrink-0 font-medium tabular-nums text-text-primary">{sections} of 4</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt>Limitations section</dt><dd className="shrink-0">{signals.has_limitations_section ? "Detected" : "Not detected"}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt>Academic affiliation pattern</dt><dd className="shrink-0">{hasAffiliation ? "Detected" : "Not detected"}</dd>
            </div>
          </dl>
          {signals.open_artifacts_detected && <p data-testid="credibility-bonus">Public code/data link detected; availability not checked.</p>}
          <details className="text-[11px] text-text-secondary">
            <summary className="cursor-pointer py-1 font-medium">What these checks mean</summary>
            <p data-testid="ref-estimate-tooltip" className="pt-1">References are estimated from layout. Section and affiliation checks look for text patterns and can miss content. They do not authenticate affiliations or assess research quality.</p>
          </details>
        </div>

        <details className="py-4">
          <summary className="cursor-pointer py-1 font-semibold text-text-primary">Verification details</summary>
          <p className="pt-1 text-[11px] text-text-secondary">{matched.length} of {providers.length} registries matched</p>
          <div className="space-y-3 pt-3">
            {providers.map(p => <article key={p.provider} aria-label={`${p.provider} verification`} className="min-w-0 space-y-2.5 rounded-xl border border-border-subtle bg-surface-panel p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-semibold text-text-primary">{p.provider}</h4>
                <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${p.status === "conflict" ? "bg-amber-500/10 text-amber-800 dark:text-amber-300" : "bg-surface-pill text-text-secondary"}`}>{labels[p.status]}</span>
              </div>
              {p.message && <p>{metadataText(p.message)}</p>}
              <dl className="space-y-1 text-[11px]">
                {p.method && <div><dt className="inline text-text-secondary">Match method: </dt><dd className="inline">{p.method === "doi" ? "DOI lookup" : "Title search"}</dd></div>}
                {p.checked_at && <div><dt className="inline text-text-secondary">Checked: </dt><dd className="inline">{checkedDate(p.checked_at, true)}</dd></div>}
              </dl>
              {safeLink(p.record_url) && <a href={safeLink(p.record_url) ?? undefined} target="_blank" rel="noopener noreferrer" className="inline-block py-1 font-medium text-blue-600 underline underline-offset-2 dark:text-accent-blue">View {p.provider} record</a>}
              {(p.title || p.doi || p.authors.length > 0) && <details className="border-t border-border-subtle pt-2">
                <summary className="cursor-pointer py-1 font-medium text-text-primary">Publication metadata</summary>
                <dl className="space-y-2.5 pt-2 text-[11px]">
                  {p.title && <div><dt className="font-medium text-text-primary">{p.status === "conflict" ? "Candidate title" : "Title"}</dt><dd>{metadataText(p.title)}</dd></div>}
                  {p.method && <div><dt className="font-medium text-text-primary">Title comparison</dt><dd>{p.match_confidence === 1 ? "Normalized title terms match" : `${Math.round(p.match_confidence * 100)}% overlap in title terms`}</dd></div>}
                  {p.doi && <div><dt className="font-medium text-text-primary">DOI</dt><dd>{p.doi}</dd></div>}
                  {p.authors.length > 0 && <div><dt className="font-medium text-text-primary">Authors</dt><dd>{metadataText(p.authors.join(", "))}</dd></div>}
                  {p.year && <div><dt className="font-medium text-text-primary">Year</dt><dd>{p.year}</dd></div>}
                  {p.publisher && <div><dt className="font-medium text-text-primary">Publisher</dt><dd>{metadataText(p.publisher)}</dd></div>}
                  {p.venue && <div><dt className="font-medium text-text-primary">Venue</dt><dd>{metadataText(p.venue)}</dd></div>}
                  {p.status === "matched" && <>
                    {p.institutions?.length ? <div><dt className="font-medium text-text-primary">Reported institutions</dt><dd>{metadataText(p.institutions.join(", "))}</dd></div> : null}
                    {p.open_access != null && <div><dt className="font-medium text-text-primary">Open access</dt><dd>{p.open_access ? "Reported" : "Not reported as open"}</dd></div>}
                    {p.repositories.map((r, i) => <div key={`repo-${i}`}><dt className="font-medium text-text-primary">Repository / host</dt><dd>{metadataText(r)}</dd></div>)}
                    {p.metadata_sources?.length ? <div><dt className="font-medium text-text-primary">Underlying metadata sources</dt><dd>{metadataText(p.metadata_sources.join(", "))}</dd></div> : null}
                    {p.related_resources.map((r, i) => <div key={`resource-${i}`}><dt className="font-medium text-text-primary">Related resource</dt><dd>{metadataText(r)}</dd></div>)}
                    {p.publication_updates.map((r, i) => <div key={`update-${i}`}><dt className="font-medium text-text-primary">Publication update</dt><dd>{metadataText(r)}</dd></div>)}
                  </>}
                </dl>
              </details>}
            </article>)}
            {!providers.length && <p>These saved results predate multi-registry checks. Upload the paper again to refresh.</p>}
          </div>
          <p className="pt-3 text-[11px] text-text-secondary">Missing records mean not verified, not untrustworthy. No recorded update is not proof that a paper has no corrections or retractions.</p>
        </details>
      </div>
      <p className="border-t border-border-subtle pt-3 text-[11px] text-text-secondary">Metadata verification does not establish scientific correctness.</p>
    </section>
  );
}
