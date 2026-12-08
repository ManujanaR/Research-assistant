import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { CredibilityCard } from "./CredibilityCard";
import { getDocumentCredibility, type CredibilityResponse, type RegistryEvidence } from "@/lib/api";

vi.mock("@/lib/api", () => ({ getDocumentCredibility: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.useRealTimers(); });

const provider: RegistryEvidence = {
  provider: "Crossref", status: "matched", title: "A research paper",
  doi: "10.5555/example", method: "doi", match_confidence: 1,
  checked_at: "2026-12-09T00:00:00Z", record_url: "https://doi.org/10.5555/example",
  authors: ["Test Author"], citation_count: 0, warnings: [], repositories: [],
  related_resources: [], publication_updates: ["correction: 10.5555/notice"], corrected: true, retracted: false,
};
const response: CredibilityResponse = {
  status: "processing", external_check: "matched", score: 80,
  badge_label: "Correction recorded", badge_variant: "warning",
  signals: { version: 2, identity_status: "partial", providers: [provider, {
    ...provider, provider: "CORE", status: "not_configured", title: null, doi: null, citation_count: null, record_url: null,
  }] }, disclaimer: "Registry metadata does not establish scientific correctness.",
};

it("shows progressive evidence, source-labelled zero citations, and missing key status without a score", async () => {
  vi.mocked(getDocumentCredibility).mockResolvedValue(response);
  render(<CredibilityCard docHash="paper" />);
  await waitFor(() => expect(screen.getByTestId("credibility-card")).toBeDefined());
  expect(screen.getByText("Checking remaining registries…")).toBeDefined();
  expect(screen.getByText(/Crossref: 0 citations/)).toBeDefined();
  expect(screen.getByText("CORE: Not configured")).toBeDefined();
  expect(screen.getByText(/Correction recorded — review/)).toBeDefined();
  expect(screen.queryByTestId("credibility-score-figure")).toBeNull();
  expect(screen.getByRole("link", { name: "View Crossref record" }).getAttribute("href")).toBe(provider.record_url);
});

it("retains partial evidence when a later poll fails", async () => {
  vi.useFakeTimers();
  vi.mocked(getDocumentCredibility).mockResolvedValueOnce(response).mockRejectedValue(new Error("offline"));
  render(<CredibilityCard docHash="paper" />);
  await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
  expect(screen.getByText(/Available evidence is shown below/)).toBeDefined();
  expect(screen.getByText(/Crossref: 0 citations/)).toBeDefined();
});

it("rejects unsafe registry links and excludes conflicting citation counts", async () => {
  vi.mocked(getDocumentCredibility).mockResolvedValue({
    ...response, status: "completed", badge_label: "Conflicting metadata",
    signals: { providers: [{ ...provider, status: "conflict", record_url: "javascript:alert(1)", citation_count: 999, warnings: ["DOI mismatch"] }] },
  });
  render(<CredibilityCard docHash="paper" />);
  await waitFor(() => expect(screen.getByTestId("credibility-card")).toBeDefined());
  expect(screen.getByText("DOI mismatch")).toBeDefined();
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.queryByText(/999 citations/)).toBeNull();
});

it("ignores a stale response after switching papers", async () => {
  let resolveOld: (data: CredibilityResponse) => void = () => {};
  vi.mocked(getDocumentCredibility).mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
  vi.mocked(getDocumentCredibility).mockResolvedValue({ ...response, status: "completed", badge_label: "New paper" });
  const view = render(<CredibilityCard docHash="old" />);
  view.rerender(<CredibilityCard docHash="new" />);
  await waitFor(() => expect(screen.getByText("New paper")).toBeDefined());
  await act(async () => { resolveOld({ ...response, status: "completed", badge_label: "Old paper" }); });
  expect(screen.queryByText("Old paper")).toBeNull();
});
