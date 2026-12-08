import React, { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError, getDocumentPdf, type UploadResponse } from "@/lib/api";
import { PdfViewerDrawer } from "./PdfViewerDrawer";
import { SourcePanel } from "./SourcePanel";

vi.mock("@/lib/api", async () => ({
  ...await vi.importActual<typeof import("@/lib/api")>("@/lib/api"),
  getDocumentPdf: vi.fn(),
}));
vi.mock("./CredibilityCard", () => ({ CredibilityCard: () => null }));

const documents: UploadResponse[] = Array.from({ length: 5 }, (_, i) => ({
  doc_hash: String(i + 1).repeat(64), filename: `paper-${i + 1}.pdf`,
  size_bytes: 100, page_count: 10, chunk_count: 10,
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("URL", Object.assign(URL, {
    createObjectURL: vi.fn(() => "blob:original"), revokeObjectURL: vi.fn(),
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("loads all five restored PDFs by hash and releases each blob when switching", async () => {
  const blobs = documents.map(d => new Blob([d.doc_hash], { type: "application/pdf" }));
  vi.mocked(getDocumentPdf).mockImplementation(async hash => blobs[documents.findIndex(d => d.doc_hash === hash)]);
  vi.mocked(URL.createObjectURL).mockImplementation(blob => `blob:paper-${blobs.indexOf(blob as Blob)}`);
  function RestoredViewer() {
    const [active, setActive] = useState(documents[0].doc_hash);
    const document = documents.find(d => d.doc_hash === active)!;
    return <PdfViewerDrawer isOpen onClose={() => {}} docHash={active} filename={document.filename} documents={documents} onSelectDocument={setActive} />;
  }
  const view = render(<RestoredViewer />);
  for (const [index, document] of documents.entries()) {
    fireEvent.change(screen.getByLabelText("Paper to view"), { target: { value: document.doc_hash } });
    await waitFor(() => expect(screen.getByLabelText("PDF Document Preview").getAttribute("data")).toBe(`blob:paper-${index}`));
    expect(getDocumentPdf).toHaveBeenLastCalledWith(document.doc_hash, expect.any(AbortSignal));
    expect(screen.getByRole("heading", { name: document.filename })).toBeDefined();
  }
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(4);
  view.unmount();
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(5);
});

it("discards a stale download after switching papers quickly", async () => {
  let finishOld!: (value: Blob) => void;
  const old = new Blob(["old"]);
  const current = new Blob(["current"]);
  vi.mocked(getDocumentPdf).mockReturnValueOnce(new Promise(resolve => { finishOld = resolve; })).mockResolvedValueOnce(current);
  const view = render(<PdfViewerDrawer isOpen onClose={() => {}} docHash={documents[0].doc_hash} />);
  expect(screen.getByText("Loading original PDF…")).toBeDefined();
  const oldSignal = vi.mocked(getDocumentPdf).mock.calls[0][1];
  view.rerender(<PdfViewerDrawer isOpen onClose={() => {}} docHash={documents[1].doc_hash} pageNumber={7} />);
  await waitFor(() => expect(screen.getByLabelText("PDF Document Preview").getAttribute("data")).toBe("blob:original#page=7"));
  await act(async () => { finishOld(old); });
  expect(oldSignal?.aborted).toBe(true);
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  expect(URL.createObjectURL).toHaveBeenCalledWith(current);
});

it("shows a missing-original message and can retry a failed download", async () => {
  vi.mocked(getDocumentPdf).mockRejectedValueOnce(new ApiError(404, "Original PDF unavailable. Upload the same PDF again to restore viewing."))
    .mockResolvedValueOnce(new Blob(["original"], { type: "application/pdf" }));
  render(<PdfViewerDrawer isOpen onClose={() => {}} docHash={documents[0].doc_hash} />);
  expect(await screen.findByRole("alert")).toBeDefined();
  expect(screen.getByText(/Upload the same PDF again/)).toBeDefined();
  expect(screen.queryByLabelText("PDF Document Preview")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry PDF" }));
  expect(await screen.findByLabelText("PDF Document Preview")).toBeDefined();
});

it("re-fetches a fresh blob after close and reopening", async () => {
  vi.mocked(getDocumentPdf).mockResolvedValue(new Blob(["original"]));
  vi.mocked(URL.createObjectURL).mockReturnValueOnce("blob:first-open").mockReturnValueOnce("blob:second-open");
  const props = { onClose: vi.fn(), docHash: documents[0].doc_hash };
  const view = render(<PdfViewerDrawer {...props} isOpen />);
  await screen.findByLabelText("PDF Document Preview");
  view.rerender(<PdfViewerDrawer {...props} isOpen={false} />);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:first-open");
  view.rerender(<PdfViewerDrawer {...props} isOpen />);
  await waitFor(() => expect(screen.getByLabelText("PDF Document Preview").getAttribute("data")).toBe("blob:second-open"));
  expect(getDocumentPdf).toHaveBeenCalledTimes(2);
});

it("offers View PDF for every paper independently of chat selection", () => {
  const onViewDocument = vi.fn();
  render(<SourcePanel documents={documents} filename={documents[0].filename} docHash={documents[0].doc_hash} selectedDocHashes={[documents[0].doc_hash]} onReset={() => {}} onViewDocument={onViewDocument} />);
  for (const document of documents) {
    fireEvent.click(screen.getByRole("button", { name: `View PDF: ${document.filename}` }));
    expect(onViewDocument).toHaveBeenLastCalledWith(document.doc_hash);
  }
});
