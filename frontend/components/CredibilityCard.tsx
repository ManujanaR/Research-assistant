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
  const labels = {
    pending: "Pending", matched: "Matched", not_found: "Not found",
    conflict: "Conflicting metadata", unavailable: "Unavailable", not_configured: "Not configured",
  };
  const safeLink = (url: string | null | undefined) => {
    try { const parsed = new URL(url ?? ""); return parsed.protocol === "https:" && !parsed.username && !parsed.password ? url : undefined; }
    catch { return undefined; }
  };
  return (
    <section data-testid="credibility-card" aria-label="Publication & Reporting Signals"
      className="bg-surface-elevated border border-border-subtle rounded-2xl p-4 text-xs space-y-3 text-text-secondary">
      <h3 className="font-semibold text-text-primary">Publication &amp; Reporting Signals</h3>
      <span data-testid="credibility-badge" className={`inline-block rounded-lg px-2 py-1 break-words ${badge_variant === "warning" ? "text-amber-700 dark:text-amber-400" : badge_variant === "success" ? "text-emerald-700 dark:text-emerald-400" : "text-text-secondary"}`}>
        {providers.length ? badge_label : "Legacy results — upload again to refresh"}
      </span>
      {isLoading && <p role="status">Checking remaining registries…</p>}
      {(isTimeout || hasError || data.status === "failed") && <p role="status">Some checks could not finish. Available evidence is shown below.</p>}
      <dl className="space-y-2 border-t border-border-subtle pt-3">
        <div><dt className="font-medium text-text-primary">Identity</dt><dd>{({ verified: "Verified identity", partial: "Partially verified", conflicting: "Conflicting metadata", not_verified: "Not verified" })[signals.identity_status ?? "not_verified"]}</dd></div>
        <div><dt className="font-medium text-text-primary">Publication</dt><dd>{signals.matched_venue || "Venue not verified"}</dd></div>
        <div><dt className="font-medium text-text-primary">Research impact</dt><dd>
          {matched.some(p => p.citation_count != null) ? matched.filter(p => p.citation_count != null).map(p => (
            <p key={p.provider}>{p.provider}: {p.citation_count} citations{p.influential_citation_count != null ? ` (${p.influential_citation_count} influential)` : ""} — {p.checked_at ? new Date(p.checked_at).toLocaleDateString() : "date unavailable"}</p>
          )) : "Citation data not verified"}
        </dd></div>
        <div><dt className="font-medium text-text-primary">Reporting completeness (local detection)</dt><dd className="space-y-1">
          <p data-testid="ref-count-text" className="whitespace-nowrap">{refs} detected</p>
          <p data-testid="ref-estimate-tooltip">References estimated from layout; verify against the PDF.</p>
          <p data-testid="section-count-text" className="whitespace-nowrap">{sections}/4 sections</p>
          <p>Limitations section: {signals.has_limitations_section ? "Detected" : "Not detected"}</p>
          <p>{(signals.author_academic_affiliation ?? signals.has_academic_affiliation) ? "Academic affiliation pattern detected (not authenticated)" : "Affiliation pattern not detected"}</p>
          {signals.open_artifacts_detected && <p data-testid="credibility-bonus">Public code/data link detected; availability not checked.</p>}
        </dd></div>
      </dl>
      <details className="border-t border-border-subtle pt-3">
        <summary className="cursor-pointer font-medium text-text-primary">Registry evidence ({matched.length} matched / {providers.length} providers)</summary>
        <div className="space-y-4 pt-3 break-words [overflow-wrap:anywhere]">
          {providers.map(p => <div key={p.provider} className="space-y-1">
            <p className="font-semibold text-text-primary">{p.provider}: {labels[p.status]}</p>
            {p.message && <p>{p.message}</p>}
            {p.checked_at && <p>Checked: {new Date(p.checked_at).toLocaleString()}</p>}
            {p.method && <p>Lookup: {p.method.toUpperCase()} · Title agreement: {Math.round(p.match_confidence * 100)}%</p>}
            {p.title && <p>{p.status === "conflict" ? "Candidate: " : ""}{p.title}</p>}
            {p.doi && <p>DOI: {p.doi}</p>}
            {p.authors.length > 0 && <p>Authors: {p.authors.join(", ")}</p>}
            {p.year && <p>Year: {p.year}</p>}
            {p.publisher && <p>Publisher: {p.publisher}</p>}
            {p.venue && <p>Venue: {p.venue}</p>}
            {p.status === "matched" && <>
              {p.institutions?.length ? <p>Reported institutions: {p.institutions.join(", ")}</p> : null}
              {p.retracted && <p className="text-amber-600">Retraction recorded — review the registry notice.</p>}
              {p.corrected && <p className="text-amber-600">Correction recorded — review the update.</p>}
              {p.open_access != null && <p>Open access: {p.open_access ? "Reported" : "Not reported as open"}</p>}
              {p.repositories.map((r, i) => <p key={`repo-${i}`}>Repository / host: {r}</p>)}
              {p.metadata_sources?.length ? <p>Underlying metadata sources: {p.metadata_sources.join(", ")}</p> : null}
              {p.related_resources.map((r, i) => <p key={`resource-${i}`}>{r}</p>)}
              {p.publication_updates.map((r, i) => <p key={`update-${i}`}>{r}</p>)}
            </>}
            {p.warnings.map(w => <p key={w} className="text-amber-600">{w}</p>)}
            {safeLink(p.record_url) && <a href={safeLink(p.record_url) ?? undefined} target="_blank" rel="noopener noreferrer" className="text-accent-blue underline">View {p.provider} record</a>}
          </div>)}
          {!providers.length && <p>These saved results predate multi-registry checks. Upload the paper again to refresh.</p>}
        </div>
      </details>
      <p className="text-[11px] text-text-muted leading-relaxed">Registry metadata and reporting signals do not establish scientific correctness. Missing records mean not verified, not untrustworthy. No recorded update is not proof that a paper has no corrections or retractions.</p>
    </section>
  );
}
