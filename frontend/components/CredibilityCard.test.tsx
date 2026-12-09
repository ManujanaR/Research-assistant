import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within, fireEvent } from "@testing-library/react";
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
  expect(within(screen.getByRole("heading", { name: "Citations" }).parentElement!).getByText("0")).toBeDefined();
  expect(within(screen.getByRole("article", { name: "CORE verification" })).getByText("Not configured")).toBeDefined();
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
  expect(within(screen.getByRole("heading", { name: "Citations" }).parentElement!).getByText("0")).toBeDefined();
});

it("rejects unsafe registry links and excludes conflicting citation counts", async () => {
  vi.mocked(getDocumentCredibility).mockResolvedValue({
    ...response, status: "completed", badge_label: "Conflicting metadata",
    signals: { providers: [{ ...provider, status: "conflict", record_url: "javascript:alert(1)", citation_count: 999, warnings: ["DOI mismatch"] }] },
  });
  render(<CredibilityCard docHash="paper" />);
  await waitFor(() => expect(screen.getByTestId("credibility-card")).toBeDefined());
  expect(screen.getByText("Crossref: DOI mismatch")).toBeDefined();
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

it("organizes encoded metadata into disclosures without rendering HTML", async () => {
  const venue = "Annals of Tropical Medicine &amp; Parasitology";
  vi.mocked(getDocumentCredibility).mockResolvedValue({
    ...response, status: "completed", badge_label: "Verified identity", badge_variant: "success",
    signals: { ...response.signals, matched_venue: venue, reference_count_estimated: 14, structure_sections_found: 2, providers: [{
      ...provider, corrected: false, venue, title: "Study &amp; results &#8212; &lt;img src=x onerror=alert(1)&gt;",
      publisher: "Research &amp; Science", authors: ["Author &amp; Colleague"],
    }] },
  });
  const view = render(<CredibilityCard docHash="paper" />);
  await screen.findByTestId("credibility-card");
  expect(screen.getAllByText("Identity verified")).toHaveLength(1);
  expect(screen.queryByText("Identity")).toBeNull();
  expect(screen.getByText("Approximately 14")).toBeDefined();
  expect(screen.getByText("2 of 4")).toBeDefined();
  expect(screen.getAllByText("Annals of Tropical Medicine & Parasitology")).toHaveLength(2);
  expect(view.container.querySelector("img")).toBeNull();
  expect(screen.getByText('Study & results — <img src=x onerror=alert(1)>')).toBeDefined();
  expect(view.container.textContent).not.toContain("&amp;");

  const verification = screen.getByText("Verification details").closest("details")!;
  const metadata = screen.getByText("Publication metadata").closest("details")!;
  expect(verification.open).toBe(false);
  expect(metadata.open).toBe(false);
  fireEvent.click(screen.getByText("Verification details"));
  fireEvent.click(screen.getByText("Publication metadata"));
  expect(verification.open).toBe(true);
  expect(metadata.open).toBe(true);
  expect(screen.getByText("Normalized title terms match")).toBeDefined();
  expect(screen.queryByText(/Title agreement: 100%/)).toBeNull();
});

it("uses one citation date for the same day and retains different provider dates", async () => {
  const first = { ...provider, corrected: false, checked_at: "2026-12-09T12:00:00Z", citation_count: 9 };
  const second = { ...first, provider: "OpenAlex" as const, citation_count: 15 };
  vi.mocked(getDocumentCredibility).mockResolvedValue({ ...response, status: "completed", signals: { providers: [first, second] } });
  const view = render(<CredibilityCard docHash="same-day" />);
  await screen.findByTestId("credibility-card");
  let citations = within(screen.getByRole("heading", { name: "Citations" }).parentElement!);
  expect(citations.getAllByText(/Checked:/)).toHaveLength(1);
  expect(citations.getByText("9")).toBeDefined();
  expect(citations.getByText("15")).toBeDefined();
  vi.mocked(getDocumentCredibility).mockResolvedValue({ ...response, status: "completed", signals: { providers: [first, { ...second, checked_at: "2026-12-07T12:00:00Z" }] } });
  view.rerender(<CredibilityCard docHash="different-days" />);
  await waitFor(() => {
    citations = within(screen.getByRole("heading", { name: "Citations" }).parentElement!);
    expect(citations.getAllByText(/Checked:/)).toHaveLength(2);
  });
});

it("keeps retraction and conflict warnings visible while verification details are closed", async () => {
  vi.mocked(getDocumentCredibility).mockResolvedValue({
    ...response, status: "completed", badge_label: "Retraction warning", badge_variant: "warning",
    signals: { providers: [{ ...provider, retracted: true, corrected: false }, {
      ...provider, provider: "OpenAlex", status: "conflict", citation_count: 999, warnings: ["Publication year differs."],
    }] },
  });
  render(<CredibilityCard docHash="paper" />);
  const warnings = await screen.findByRole("note", { name: "Publication warnings" });
  expect(within(warnings).getByText(/Crossref: Retraction recorded/)).toBeDefined();
  expect(within(warnings).getByText("OpenAlex: Publication year differs.")).toBeDefined();
  expect(screen.getByText("Verification details").closest("details")!.open).toBe(false);
  const citations = within(screen.getByRole("heading", { name: "Citations" }).parentElement!);
  expect(citations.queryByText("999")).toBeNull();
});
