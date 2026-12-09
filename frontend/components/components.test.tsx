import React from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  within,
  act,
} from "@testing-library/react";

import { UploadZone } from "./UploadZone";
import { SummaryView } from "./SummaryView";
import { SourceCard } from "./SourceCard";
import { SourcePanel } from "./SourcePanel";
import { StudioPanel } from "./StudioPanel";
import { ChatPanel } from "./ChatPanel";
import { ExportButton } from "./ExportButton";
import { ThemeToggle } from "./ThemeToggle";
import { HeaderSecondaryActions } from "./HeaderSecondaryActions";
import { PwaInstallControl } from "./PwaInstallControl";
import { AuthPanel } from "./AuthPanel";
import { ConvertLink } from "./ConvertLink";
import { CredibilityCard } from "./CredibilityCard";
import { ProfileMenu } from "./ProfileMenu";
import { ProfileForm } from "./ProfileForm";
import { ChangePasswordForm } from "./ChangePasswordForm";
import { HelpButton } from "./HelpButton";
import { HelpPanel } from "./HelpPanel";
import { ViewPdfButton } from "./ViewPdfButton";
import { PdfViewerDrawer } from "./PdfViewerDrawer";
import Home from "@/app/page";
import {
  ApiError,
  uploadPdf,
  getSummary,
  streamChat,
  getMe,
  getProfile,
  updateProfile,
  changePassword,
  signIn,
  signUp,
  signOut,
  exportReport,
  SummaryResponse,
  getDocumentCredibility,
  CredibilityResponse,
  getDocumentPdf,
  listDocuments,
  listWorkspaces,
  getWorkspace,
  updateWorkspace,
} from "@/lib/api";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    uploadPdf: vi.fn(),
    getSummary: vi.fn(),
    streamChat: vi.fn(),
    getMe: vi.fn(),
    getProfile: vi.fn(),
    updateProfile: vi.fn(),
    changePassword: vi.fn(),
    signIn: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
    exportReport: vi.fn(),
    getDocumentCredibility: vi.fn(),
    getDocumentPdf: vi.fn(),
    listDocuments: vi.fn(),
    listWorkspaces: vi.fn(),
    getWorkspace: vi.fn(),
    updateWorkspace: vi.fn(),
  };
});

function mockMatchMedia(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("Frontend UI Components", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getMe).mockResolvedValue({
      id: "user-1",
      email: "user@example.com",
    });
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
  });

  describe("UploadZone", () => {
    it("renders in idle state", () => {
      render(<UploadZone onUploaded={() => {}} />);
      expect(
        screen.getByText("Click to upload or drag and drop")
      ).toBeDefined();
      expect(
        screen.getByRole("button", { name: /click to upload/i })
      ).toBeDefined();
    });

    it("shows 415-style message without calling uploadPdf when file is text/plain", async () => {
      const onUploaded = vi.fn();
      render(<UploadZone onUploaded={onUploaded} />);

      const file = new File(["not a pdf"], "notes.txt", { type: "text/plain" });
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;

      fireEvent.change(input, { target: { files: [file] } });

      await waitFor(() => {
        expect(
          screen.getByText("Invalid file type: only application/pdf is accepted.")
        ).toBeDefined();
      });

      expect(uploadPdf).not.toHaveBeenCalled();
      expect(onUploaded).not.toHaveBeenCalled();
    });

    it("calls uploadPdf once and shows loading, then calls onUploaded for valid PDF", async () => {
      const onUploaded = vi.fn();
      const mockResult = {
        doc_hash: "a".repeat(64),
        filename: "paper.pdf",
        size_bytes: 2048,
        page_count: 5,
        chunk_count: 12,
      };

      vi.mocked(uploadPdf).mockImplementation(
        () =>
          new Promise((resolve) => {
            setTimeout(() => resolve(mockResult), 50);
          })
      );

      render(<UploadZone onUploaded={onUploaded} />);

      const file = new File(["dummy pdf bytes"], "paper.pdf", {
        type: "application/pdf",
      });
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;

      fireEvent.change(input, { target: { files: [file] } });

      expect(
        screen.getByText("Uploading and analyzing research paper...")
      ).toBeDefined();

      await waitFor(() => {
        expect(uploadPdf).toHaveBeenCalledTimes(1);
        expect(onUploaded).toHaveBeenCalledWith(mockResult);
      });
    });

    it("shows server ApiError detail on failure", async () => {
      const errorDetail = "File exceeds maximum allowed size of 20MB.";
      vi.mocked(uploadPdf).mockRejectedValueOnce(new ApiError(413, errorDetail));

      render(<UploadZone onUploaded={() => {}} />);

      const file = new File(["large pdf content"], "paper.pdf", {
        type: "application/pdf",
      });
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;

      fireEvent.change(input, { target: { files: [file] } });

      await waitFor(() => {
        expect(screen.getByRole("alert")).toBeDefined();
        expect(screen.getByText(errorDetail)).toBeDefined();
      });
    });

    it("shows OCR note when upload response has ocr_used true", async () => {
      const onUploaded = vi.fn();
      const mockResult = {
        doc_hash: "b".repeat(64),
        filename: "scanned.pdf",
        size_bytes: 4096,
        page_count: 3,
        chunk_count: 8,
        ocr_used: true,
      };

      vi.mocked(uploadPdf).mockResolvedValueOnce(mockResult);

      render(<UploadZone onUploaded={onUploaded} />);

      const file = new File(["scanned bytes"], "scanned.pdf", {
        type: "application/pdf",
      });
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;

      fireEvent.change(input, { target: { files: [file] } });

      await waitFor(() => {
        expect(
          screen.getByText(
            "This paper was read with OCR. Check the summary against the original."
          )
        ).toBeDefined();
      });
    });

    it("does not show OCR note when upload response has ocr_used false or omitted", async () => {
      const onUploaded = vi.fn();
      const mockResult = {
        doc_hash: "c".repeat(64),
        filename: "digital.pdf",
        size_bytes: 4096,
        page_count: 3,
        chunk_count: 8,
        ocr_used: false,
      };

      vi.mocked(uploadPdf).mockResolvedValueOnce(mockResult);

      render(<UploadZone onUploaded={onUploaded} />);

      const file = new File(["digital bytes"], "digital.pdf", {
        type: "application/pdf",
      });
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;

      fireEvent.change(input, { target: { files: [file] } });

      await waitFor(() => {
        expect(onUploaded).toHaveBeenCalledWith(mockResult);
      });

      expect(
        screen.queryByText(
          "This paper was read with OCR. Check the summary against the original."
        )
      ).toBeNull();
    });

    it("shows OCR note when ocr_used prop is true and hides when false", () => {
      const { rerender } = render(
        <UploadZone onUploaded={() => {}} ocr_used={true} />
      );
      expect(
        screen.getByText(
          "This paper was read with OCR. Check the summary against the original."
        )
      ).toBeDefined();

      rerender(<UploadZone onUploaded={() => {}} ocr_used={false} />);
      expect(
        screen.queryByText(
          "This paper was read with OCR. Check the summary against the original."
        )
      ).toBeNull();
    });
  });

  describe("SummaryView", () => {
    const mockSummary: SummaryResponse = {
      header: {
        title: "Attention Is All You Need",
        authors: "Vaswani et al.",
        abstract: "The dominant sequence transduction models are based on complex recurrent or convolutional neural networks.",
      },
      title_authors_abstract: "Attention Is All You Need by Vaswani et al.",
      problem_statement: "Recurrence creates computational bottlenecks.",
      methodology: "Transformer architecture with multi-head self-attention.",
      key_results: "BLEU score of 28.4 on WMT 2014 English-to-German.",
      conclusion: "Self-attention can replace recurrence entirely.",
    };

    it("renders the loading skeleton when isLoading is true", () => {
      render(<SummaryView summary={null} isLoading={true} error={null} />);
      expect(screen.getByTestId("summary-loading")).toBeDefined();
    });

    it("renders the empty message when summary is null, not loading, and no error", () => {
      render(<SummaryView summary={null} isLoading={false} error={null} />);
      expect(screen.getByText("No summary available")).toBeDefined();
      expect(
        screen.getByText(/upload a research paper to generate a structured/i)
      ).toBeDefined();
    });

    it("renders the error text when error is provided", () => {
      const errorMessage = "Failed to load summary: 500 internal server error";
      render(
        <SummaryView summary={null} isLoading={false} error={errorMessage} />
      );
      expect(screen.getByRole("alert")).toBeDefined();
      expect(screen.getByText(errorMessage)).toBeDefined();
    });

    it("renders all five sections with only the first section expanded by default", () => {
      render(
        <SummaryView summary={mockSummary} isLoading={false} error={null} />
      );

      const headings = screen.getAllByRole("heading", { level: 3 });
      expect(headings).toHaveLength(5);

      const expectedHeadings = [
        "Title, Authors & Abstract",
        "Problem Statement",
        "Methodology",
        "Key Results",
        "Conclusion",
      ];

      headings.forEach((h, index) => {
        expect(h.textContent?.trim()).toBe(expectedHeadings[index]);
      });

      // Section 1 is expanded by default with title, authors, and abstract
      expect(screen.getByText("Attention Is All You Need")).toBeDefined();
      expect(screen.getByText("Vaswani et al.")).toBeDefined();
      expect(
        screen.getByText(
          "The dominant sequence transduction models are based on complex recurrent or convolutional neural networks."
        )
      ).toBeDefined();

      // Sections 2-5 are collapsed by default
      expect(
        screen.queryByText("Self-attention can replace recurrence entirely.")
      ).toBeNull();
      expect(
        screen.queryByText("Recurrence creates computational bottlenecks.")
      ).toBeNull();

      // Clicking Conclusion section expands it
      const conclusionCard = screen.getByTestId("summary-card-conclusion");
      const toggle = conclusionCard.querySelector('[role="button"]')!;
      fireEvent.click(toggle);

      expect(
        screen.getByText("Self-attention can replace recurrence entirely.")
      ).toBeDefined();
    });

    it("renders title, authors, and abstract separately in the header card", () => {
      render(
        <SummaryView summary={mockSummary} isLoading={false} error={null} />
      );

      const titleHeading = screen.getByTestId("header-title");
      expect(titleHeading.textContent).toBe("Attention Is All You Need");

      const authorsLine = screen.getByTestId("header-authors");
      expect(authorsLine.textContent).toBe("Vaswani et al.");

      const abstractPara = screen.getByTestId("header-abstract");
      expect(abstractPara.textContent).toBe(
        "The dominant sequence transduction models are based on complex recurrent or convolutional neural networks."
      );
    });

    it("section copy button copies plain text and shows Copied confirmation", async () => {
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.assign(navigator, {
        clipboard: { writeText: writeTextMock },
      });

      render(
        <SummaryView summary={mockSummary} isLoading={false} error={null} />
      );

      const copyBtn = screen.getByRole("button", {
        name: "Copy Title, Authors & Abstract",
      });
      fireEvent.click(copyBtn);

      const expectedText = `${mockSummary.header.title}\n${mockSummary.header.authors}\n\n${mockSummary.header.abstract}`;
      expect(writeTextMock).toHaveBeenCalledWith(expectedText);

      await waitFor(() => {
        expect(screen.getByText("Copied")).toBeDefined();
      });
    });

    it("clipboard failure displays a visible error message", async () => {
      const writeTextMock = vi
        .fn()
        .mockRejectedValue(new Error("Clipboard permission denied"));
      Object.assign(navigator, {
        clipboard: { writeText: writeTextMock },
      });

      render(
        <SummaryView summary={mockSummary} isLoading={false} error={null} />
      );

      const copyBtn = screen.getByRole("button", {
        name: "Copy Title, Authors & Abstract",
      });
      fireEvent.click(copyBtn);

      await waitFor(() => {
        expect(screen.getByText("Failed to copy")).toBeDefined();
      });
    });
  });

  describe("SourceCard", () => {
    it("shows page badge with page number only when expanded", () => {
      render(
        <SourceCard
          source={{
            page_number: 2,
            snippet: "Snippet text on page 2",
          }}
        />
      );

      // Collapsed initially
      expect(screen.queryByTestId("page-badge")).toBeNull();
      expect(screen.queryByText(/Snippet text on page 2/)).toBeNull();

      const toggleButton = screen.getByRole("button", { name: /show passage/i });
      fireEvent.click(toggleButton);

      const badge = screen.getByTestId("page-badge");
      expect(badge.textContent).toBe("Page 2");
      expect(screen.getByTestId("source-snippet").textContent).toBe(
        "Snippet text on page 2"
      );
    });

    it("shows no badge and no text containing null or undefined when page_number is null", () => {
      const { container } = render(
        <SourceCard
          initiallyExpanded={true}
          source={{
            page_number: null,
            snippet: "Excerpt without explicit page number",
          }}
        />
      );

      expect(screen.queryByTestId("page-badge")).toBeNull();
      expect(container.textContent).not.toContain("null");
      expect(container.textContent).not.toContain("undefined");
      expect(container.textContent).not.toContain("Page");
      expect(screen.getByTestId("source-snippet").textContent).toBe(
        "Excerpt without explicit page number"
      );
    });

    it("passage is hidden until expand button is pressed, and aria-expanded flips", () => {
      const snippetText = "This is a detailed excerpt from the paper.";
      render(
        <SourceCard
          source={{
            page_number: 1,
            snippet: snippetText,
          }}
        />
      );

      const toggleButton = screen.getByRole("button", { name: /show passage/i });
      expect(toggleButton.getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByTestId("source-snippet")).toBeNull();

      fireEvent.click(toggleButton);

      expect(toggleButton.getAttribute("aria-expanded")).toBe("true");
      expect(screen.getByTestId("source-snippet").textContent).toBe(snippetText);

      fireEvent.click(toggleButton);
      expect(toggleButton.getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByTestId("source-snippet")).toBeNull();
    });

    it("an empty sources event renders no citation block", () => {
      const { container } = render(<SourceCard sources={[]} />);
      expect(container.firstChild).toBeNull();
      expect(screen.queryByTestId("citation-block")).toBeNull();
    });

    it("opens a source at its validated document and page", () => {
      const onOpenSource = vi.fn();
      const source = {
        page_number: 6,
        snippet: "Evidence",
        doc_hash: "a".repeat(64),
      };
      render(
        <SourceCard
          source={source}
          initiallyExpanded={true}
          onOpenSource={onOpenSource}
        />
      );

      fireEvent.click(screen.getByTestId("page-badge"));

      expect(onOpenSource).toHaveBeenCalledWith(source);
    });
  });

  describe("SourcePanel and StudioPanel", () => {
    it("SourcePanel renders paper list filename, stats, ready badge, and add button", () => {
      const onReset = vi.fn();
      render(
        <SourcePanel
          filename="very-long-academic-paper-title-2026.pdf"
          documents={[{ doc_hash: "a".repeat(64), filename: "very-long-academic-paper-title-2026.pdf", size_bytes: 100, page_count: 14, chunk_count: 42 }]}
          pageCount={14}
          chunkCount={42}
          onReset={onReset}
          isReady={true}
        />
      );

      const titleEl = screen.getByTitle("very-long-academic-paper-title-2026.pdf");
      expect(titleEl).toBeDefined();
      expect(screen.getByText(/14 pages/i)).toBeDefined();
      expect(screen.getByText(/42 indexed/i)).toBeDefined();
      expect(screen.getByTestId("ready-badge")).toBeDefined();

      const resetBtn = screen.getByRole("button", {
        name: /add another paper/i,
      });
      fireEvent.click(resetBtn);
      expect(onReset).toHaveBeenCalledTimes(1);
    });

    it("StudioPanel renders summary header and child SummaryView", () => {
      render(<StudioPanel summary={null} isLoading={false} error={null} />);
      expect(screen.getByText("Summary")).toBeDefined();
      expect(screen.getByText("No summary available")).toBeDefined();
    });

    it("StudioPanel selects each paper summary from an accessible dropdown", () => {
      const onSelectDocument = vi.fn();
      const documents = [
        { doc_hash: "a".repeat(64), filename: "paper-a.pdf", size_bytes: 1, page_count: 2, chunk_count: 3 },
        { doc_hash: "b".repeat(64), filename: "paper-b.pdf", size_bytes: 1, page_count: 4, chunk_count: 5 },
      ];
      render(
        <StudioPanel
          summary={null}
          isLoading={false}
          error={null}
          documents={documents}
          activeDocHash={documents[0].doc_hash}
          onSelectDocument={onSelectDocument}
        />
      );

      fireEvent.change(screen.getByRole("combobox", { name: "Choose paper summary" }), {
        target: { value: documents[1].doc_hash },
      });
      expect(onSelectDocument).toHaveBeenCalledWith(documents[1].doc_hash);
    });

    it("renders ConvertLink with text 'Convert other files' when no paper is loaded", () => {
      render(<SourcePanel filename={null} onReset={vi.fn()} />);
      const link = screen.getByRole("link", { name: /convert other files/i });
      expect(link).toBeDefined();
      expect(link.getAttribute("href")).toBe("https://www.ilovepdf.com");
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
      expect(
        screen.getByText(
          "Opens iLovePDF in a new tab. Your file is sent to iLovePDF, not to us."
        )
      ).toBeDefined();
    });

    it("keeps ConvertLink visible when a paper is loaded", () => {
      render(
        <SourcePanel
          filename="test.pdf"
          pageCount={5}
          chunkCount={10}
          onReset={vi.fn()}
        />
      );
      expect(
        screen.queryByRole("link", { name: /convert other files/i })
      ).toBeDefined();
      expect(
        screen.queryByText(
          "Opens iLovePDF in a new tab. Your file is sent to iLovePDF, not to us."
        )
      ).toBeDefined();
    });

    it("only one upload control is rendered before upload", () => {
      render(<SourcePanel filename={null} onReset={vi.fn()} />);

      // Single drop zone is rendered
      expect(
        screen.getByText("Click to upload or drag and drop")
      ).toBeDefined();
      expect(
        screen.getByText("PDF documents only (up to 20MB)")
      ).toBeDefined();
      expect(
        screen.getAllByRole("button", { name: /click to upload/i })
      ).toHaveLength(1);

      // The "+ Add PDF Document" button is removed
      expect(
        screen.queryByRole("button", { name: /add pdf document/i })
      ).toBeNull();

      // Only one file input is rendered in the DOM
      const fileInputs = document.querySelectorAll('input[type="file"]');
      expect(fileInputs).toHaveLength(1);
    });

    it("the drop zone accepts a file through click and through a drop event", async () => {
      const mockResult = {
        doc_hash: "d".repeat(64),
        filename: "test-paper.pdf",
        size_bytes: 1024,
        page_count: 4,
        chunk_count: 10,
      };
      vi.mocked(uploadPdf).mockResolvedValue(mockResult);

      // 1. Through click / file input change
      const onUploadedClick = vi.fn();
      const { unmount } = render(
        <UploadZone onUploaded={onUploadedClick} />
      );

      const dropZoneClick = screen.getByRole("button", {
        name: /click to upload/i,
      });
      fireEvent.click(dropZoneClick);

      const fileClick = new File(["click pdf"], "test-paper.pdf", {
        type: "application/pdf",
      });
      const inputClick = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;
      fireEvent.change(inputClick, { target: { files: [fileClick] } });

      await waitFor(() => {
        expect(onUploadedClick).toHaveBeenCalledWith(mockResult);
      });
      unmount();

      // 2. Through drop event
      const onUploadedDrop = vi.fn();
      render(<UploadZone onUploaded={onUploadedDrop} />);

      const dropZone = screen.getByRole("button", {
        name: /click to upload/i,
      });
      const fileDrop = new File(["drop pdf"], "test-paper.pdf", {
        type: "application/pdf",
      });

      fireEvent.dragOver(dropZone);
      fireEvent.drop(dropZone, {
        dataTransfer: { files: [fileDrop] },
      });

      await waitFor(() => {
        expect(onUploadedDrop).toHaveBeenCalledWith(mockResult);
      });
    });

    it("preserves upload progress, errors, and OCR notices without the duplicate row", async () => {
      let rejectUpload!: (reason: Error) => void;
      vi.mocked(uploadPdf).mockReturnValueOnce(new Promise((_, reject) => { rejectUpload = reject; }));
      render(<UploadZone filename="existing.pdf" showUploadedFile={false} ocrUsed={true} onUploaded={vi.fn()} />);
      expect(screen.queryByTestId("compact-source-row")).toBeNull();
      expect(screen.getByTestId("ocr-note")).toBeDefined();
      fireEvent.change(document.querySelector('input[type="file"]')!, {
        target: { files: [new File(["pdf"], "next.pdf", { type: "application/pdf" })] },
      });
      expect(screen.getByRole("status").textContent).toContain("Uploading");
      rejectUpload(new Error("Upload failed"));
      await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Upload failed"));
      expect(screen.queryByRole("status")).toBeNull();
    });

    it("keeps one add-paper control and the file input after upload", () => {
      const onAddPaper = vi.fn();
      const paper = { doc_hash: "a".repeat(64), filename: "attention-mechanism.pdf", size_bytes: 100, page_count: 1, chunk_count: 1 };
      const { rerender } = render(<SourcePanel filename={paper.filename} documents={[paper]} onReset={vi.fn()} onAddPaper={onAddPaper} />);
      expect(screen.getByText(paper.filename)).toBeDefined();
      expect(screen.queryByTestId("compact-source-row")).toBeNull();
      expect(screen.queryByRole("button", { name: /upload another paper/i })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Add another paper" }));
      expect(onAddPaper).toHaveBeenCalledTimes(1);
      expect(document.querySelectorAll('input[type="file"]')).toHaveLength(1);
      rerender(<SourcePanel filename={paper.filename} documents={Array.from({length: 5}, (_, i) => ({...paper, doc_hash: String(i).repeat(64)}))} onReset={vi.fn()} onAddPaper={onAddPaper} />);
      expect((screen.getByRole("button", { name: "5 paper limit reached" }) as HTMLButtonElement).disabled).toBe(true);
      expect((document.querySelector('input[type="file"]') as HTMLInputElement).disabled).toBe(true);
    });

  });

  describe("ConvertLink", () => {
    it("renders the button with text 'Convert other files' and caption with exact wording", () => {
      render(<ConvertLink />);
      const btn = screen.getByRole("link", { name: /convert other files/i });
      expect(btn).toBeDefined();
      expect(screen.getByText("Convert other files")).toBeDefined();
      expect(
        screen.getByText(
          "Opens iLovePDF in a new tab. Your file is sent to iLovePDF, not to us."
        )
      ).toBeDefined();
    });

    it("has href https://www.ilovepdf.com, and target='_blank' and rel='noopener noreferrer'", () => {
      render(<ConvertLink />);
      const link = screen.getByRole("link", { name: /convert other files/i });
      expect(link.getAttribute("href")).toBe("https://www.ilovepdf.com");
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    });
  });

  describe("ChatPanel", () => {
    const docHash = "1234567890abcdef".repeat(4);

    it("empty state shows the prompt", () => {
      render(<ChatPanel docHash={docHash} />);
      expect(
        screen.getByText("Ask a question about this paper.")
      ).toBeDefined();
      expect(screen.getByTestId("chat-empty-state")).toBeDefined();
    });

    it("the empty state upload card displays when status is none", () => {
      render(<ChatPanel docHash="" documentStatus="none" />);
      expect(screen.getByTestId("chat-upload-card")).toBeDefined();
      expect(
        screen.getByText(
          "A research paper must be uploaded before questions can be asked."
        )
      ).toBeDefined();
      expect(
        screen.getByRole("button", { name: "Upload Research Paper" })
      ).toBeDefined();
      expect(screen.queryByTestId("chat-empty-state")).toBeNull();
    });

    it("the center upload button and mobile card are hidden at lg and rendered below lg", () => {
      render(<ChatPanel docHash="" documentStatus="none" />);
      const card = screen.getByTestId("chat-upload-card");
      expect(card.className).toContain("lg:hidden");

      const uploadBtn = screen.getByRole("button", {
        name: "Upload Research Paper",
      });
      expect(uploadBtn).toBeDefined();
      expect(uploadBtn.className).toContain("lg:hidden");
      expect(uploadBtn.getAttribute("aria-label")).toBe("Upload Research Paper");
    });

    it("the desktop zero-state helper text is visible at lg with no redundant button", () => {
      render(<ChatPanel docHash="" documentStatus="none" />);
      const desktopZeroState = screen.getByTestId("chat-desktop-zero-state");
      expect(desktopZeroState.className).toContain("hidden");
      expect(desktopZeroState.className).toContain("lg:flex");

      const helperText = screen.getByText(
        "Upload a research paper from the sidebar to begin analysis and Q&A."
      );
      expect(helperText).toBeDefined();
      expect(desktopZeroState.contains(helperText)).toBe(true);

      // Verify no button is present in the desktop zero-state
      expect(within(desktopZeroState).queryByRole("button")).toBeNull();
    });

    it("the scrolling message container retains unclipped overflow behavior and wraps empty state in inner layout", () => {
      render(<ChatPanel docHash="" documentStatus="none" />);
      const messageContainer = screen.getByTestId("chat-messages-container");
      expect(messageContainer.className).toContain("overflow-y-auto");
      expect(messageContainer.className).toContain("min-h-0");
      expect(messageContainer.className).not.toContain("justify-center");
      expect(messageContainer.className).not.toContain("items-center");

      const zeroStateWrapper = screen.getByTestId("chat-zero-state");
      expect(zeroStateWrapper.className).toContain("flex");
      expect(zeroStateWrapper.className).toContain("flex-col");
      expect(zeroStateWrapper.className).toContain("items-center");
      expect(zeroStateWrapper.className).toContain("justify-center");
      expect(zeroStateWrapper.className).toContain("h-full");
      expect(zeroStateWrapper.className).toContain("min-h-0");
      expect(zeroStateWrapper.className).toContain("text-center");
      expect(zeroStateWrapper.className).toContain("p-6");
    });

    it("the placeholder correctly updates across none, indexing, and ready", () => {
      const { rerender } = render(<ChatPanel docHash="" documentStatus="none" />);
      expect(
        screen.getByPlaceholderText(
          "Upload a research paper first to ask questions..."
        )
      ).toBeDefined();

      rerender(<ChatPanel docHash="" documentStatus="indexing" />);
      expect(
        screen.getByPlaceholderText("Indexing paper chunks, please wait...")
      ).toBeDefined();

      rerender(<ChatPanel docHash={docHash} documentStatus="ready" />);
      expect(
        screen.getByPlaceholderText("Ask any question about this paper...")
      ).toBeDefined();
    });

    it("the upload button triggers the file input ref", () => {
      const onUploadClick = vi.fn();
      render(
        <ChatPanel
          docHash=""
          documentStatus="none"
          onUploadClick={onUploadClick}
        />
      );

      const uploadBtn = screen.getByRole("button", {
        name: "Upload Research Paper",
      });
      expect(uploadBtn).toBeDefined();
      fireEvent.click(uploadBtn);
      expect(onUploadClick).toHaveBeenCalledTimes(1);
    });

    it("the upload button triggers fileInputRef click when provided", () => {
      const fakeInput = document.createElement("input");
      fakeInput.type = "file";
      const clickSpy = vi.spyOn(fakeInput, "click");
      const ref = { current: fakeInput };

      render(
        <ChatPanel
          docHash=""
          documentStatus="none"
          fileInputRef={ref as any}
        />
      );

      const uploadBtn = screen.getByRole("button", {
        name: "Upload Research Paper",
      });
      fireEvent.click(uploadBtn);
      expect(clickSpy).toHaveBeenCalledTimes(1);
    });

    describe("Persona Suggestion Chips", () => {
      it("suggestion chips render only when documentStatus is ready", () => {
        const { rerender } = render(<ChatPanel docHash="" documentStatus="none" />);
        expect(screen.queryByTestId("suggestion-chips-bar")).toBeNull();
        expect(screen.queryByTestId("persona-tablist")).toBeNull();
        expect(screen.queryByTestId("mobile-centered-chips")).toBeNull();
        expect(screen.queryByTestId("desktop-suggestion-chips")).toBeNull();

        rerender(<ChatPanel docHash="" documentStatus="indexing" />);
        expect(screen.queryByTestId("suggestion-chips-bar")).toBeNull();
        expect(screen.queryByTestId("persona-tablist")).toBeNull();
        expect(screen.queryByTestId("mobile-centered-chips")).toBeNull();
        expect(screen.queryByTestId("desktop-suggestion-chips")).toBeNull();

        rerender(<ChatPanel docHash={docHash} documentStatus="ready" />);
        expect(screen.getByTestId("suggestion-chips-bar")).toBeDefined();
        expect(screen.getByTestId("persona-tablist")).toBeDefined();
        expect(screen.getByTestId("desktop-suggestion-chips")).toBeDefined();
        expect(screen.getByTestId("mobile-centered-chips")).toBeDefined();
      });

      it("switching tabs updates the active chip set and toggles aria-selected attributes", () => {
        render(<ChatPanel docHash={docHash} documentStatus="ready" />);

        const readerTab = screen.getByRole("tab", { name: "Reader" });
        const authorTab = screen.getByRole("tab", { name: "Author" });

        // Default tab is Reader
        expect(readerTab.getAttribute("aria-selected")).toBe("true");
        expect(authorTab.getAttribute("aria-selected")).toBe("false");

        // Verify Reader chips are present
        expect(screen.getByTestId("desktop-chip-reader-core-findings")).toBeDefined();
        expect(screen.getByTestId("desktop-chip-reader-methodology")).toBeDefined();
        expect(screen.getByTestId("desktop-chip-reader-dataset-setup")).toBeDefined();

        expect(screen.queryByTestId("desktop-chip-author-flaws-limitations")).toBeNull();

        // Switch to Author tab
        fireEvent.click(authorTab);

        expect(readerTab.getAttribute("aria-selected")).toBe("false");
        expect(authorTab.getAttribute("aria-selected")).toBe("true");

        // Verify Author chips are now displayed
        expect(screen.getByTestId("desktop-chip-author-flaws-limitations")).toBeDefined();
        expect(screen.getByTestId("desktop-chip-author-gaps-improvements")).toBeDefined();
        expect(screen.getByTestId("desktop-chip-author-abstract-vs-findings")).toBeDefined();

        expect(screen.queryByTestId("desktop-chip-reader-core-findings")).toBeNull();
      });

      it("Left and Right arrow keys switch between the tab buttons with focus", () => {
        render(<ChatPanel docHash={docHash} documentStatus="ready" />);

        const readerTab = screen.getByRole("tab", { name: "Reader" });
        const authorTab = screen.getByRole("tab", { name: "Author" });

        readerTab.focus();
        expect(document.activeElement).toBe(readerTab);

        // ArrowRight moves from Reader to Author
        fireEvent.keyDown(readerTab, { key: "ArrowRight" });
        expect(authorTab.getAttribute("aria-selected")).toBe("true");
        expect(readerTab.getAttribute("aria-selected")).toBe("false");
        expect(document.activeElement).toBe(authorTab);

        // ArrowRight wraps from Author back to Reader
        fireEvent.keyDown(authorTab, { key: "ArrowRight" });
        expect(readerTab.getAttribute("aria-selected")).toBe("true");
        expect(authorTab.getAttribute("aria-selected")).toBe("false");
        expect(document.activeElement).toBe(readerTab);

        // ArrowLeft moves from Reader to Author
        fireEvent.keyDown(readerTab, { key: "ArrowLeft" });
        expect(authorTab.getAttribute("aria-selected")).toBe("true");
        expect(readerTab.getAttribute("aria-selected")).toBe("false");
        expect(document.activeElement).toBe(authorTab);
      });

      it("clicking a chip populates the input with the exact full question text and does not invoke send callback", () => {
        render(<ChatPanel docHash={docHash} documentStatus="ready" />);

        const textarea = screen.getByPlaceholderText(
          "Ask any question about this paper..."
        ) as HTMLTextAreaElement;
        expect(textarea.value).toBe("");

        // Click desktop Core Findings chip
        const coreFindingsChip = screen.getByTestId("desktop-chip-reader-core-findings");
        fireEvent.click(coreFindingsChip);

        expect(textarea.value).toBe(
          "What are the core findings and main conclusions?"
        );
        expect(streamChat).not.toHaveBeenCalled();

        // Click mobile Methodology chip
        const methodologyMobileChip = screen.getByTestId("mobile-chip-reader-methodology");
        fireEvent.click(methodologyMobileChip);

        expect(textarea.value).toBe(
          "Summarize the methodology used in this paper."
        );
        expect(streamChat).not.toHaveBeenCalled();
      });

      it("sends the selected persona with the chat request", async () => {
        vi.mocked(streamChat).mockImplementation(async (_params, handlers) => {
          handlers.onDone();
        });
        render(<ChatPanel docHash={docHash} documentStatus="ready" />);

        fireEvent.click(screen.getByRole("tab", { name: "Author" }));
        fireEvent.change(
          screen.getByPlaceholderText("Ask any question about this paper..."),
          { target: { value: "Critique the requirements." } }
        );
        fireEvent.click(screen.getByRole("button", { name: /send message/i }));

        await waitFor(() => expect(streamChat).toHaveBeenCalledTimes(1));
        expect(vi.mocked(streamChat).mock.calls[0][0].persona).toBe("author");
      });

      it("sends the exact selected multi-paper scope", async () => {
        vi.mocked(streamChat).mockImplementation(async (_params, handlers) => {
          handlers.onDone();
        });
        const hashes = ["a".repeat(64), "b".repeat(64)];
        render(
          <ChatPanel
            docHash={hashes[0]}
            docHashes={hashes}
            documentStatus="ready"
          />
        );

        expect(screen.getByText("2 papers selected · Paper only")).toBeDefined();
        expect(
          screen.getByText("Ask, compare, or synthesize across 2 selected papers.")
        ).toBeDefined();

        fireEvent.change(
          screen.getByPlaceholderText("Ask across the selected papers..."),
          { target: { value: "Which paper discusses transformers?" } }
        );
        fireEvent.click(screen.getByRole("button", { name: /send message/i }));

        await waitFor(() => expect(streamChat).toHaveBeenCalledTimes(1));
        expect(vi.mocked(streamChat).mock.calls[0][0]).toMatchObject({
          doc_hashes: hashes,
        });
        expect(vi.mocked(streamChat).mock.calls[0][0].doc_hash).toBeUndefined();
      });

      it("uses the retained single-paper scope instead of the newly active paper", async () => {
        vi.mocked(streamChat).mockImplementation(async (_params, handlers) => {
          handlers.onDone();
        });
        const retainedHash = "a".repeat(64);
        render(
          <ChatPanel
            docHash={"b".repeat(64)}
            docHashes={[retainedHash]}
            documentStatus="ready"
          />
        );

        fireEvent.change(
          screen.getByPlaceholderText("Ask any question about this paper..."),
          { target: { value: "Keep this conversation." } }
        );
        fireEvent.click(screen.getByRole("button", { name: /send message/i }));

        await waitFor(() => expect(streamChat).toHaveBeenCalledTimes(1));
        expect(vi.mocked(streamChat).mock.calls[0][0].doc_hash).toBe(retainedHash);
      });

      it("on mobile with messages > 0, centered chips are hidden, and suggestions button opens mobile panel", () => {
        render(
          <ChatPanel
            docHash={docHash}
            documentStatus="ready"
            messages={[
              { id: "m1", role: "user", content: "What is this paper about?" },
            ]}
          />
        );

        // Centered chips in empty-state must NOT be rendered when messages exist
        expect(screen.queryByTestId("mobile-centered-chips")).toBeNull();

        // Suggestions toggle button is present
        const toggleBtn = screen.getByTestId("mobile-suggestions-toggle");
        expect(toggleBtn).toBeDefined();
        expect(screen.queryByTestId("mobile-suggestions-panel")).toBeNull();

        // Open suggestions panel
        fireEvent.click(toggleBtn);
        const panel = screen.getByTestId("mobile-suggestions-panel");
        expect(panel).toBeDefined();

        // Click a chip inside the lightweight mobile panel
        const datasetChip = within(panel).getByText(
          "What dataset or experimental setup was evaluated?"
        );
        fireEvent.click(datasetChip);

        const textarea = screen.getByPlaceholderText(
          "Ask any question about this paper..."
        ) as HTMLTextAreaElement;
        expect(textarea.value).toBe(
          "What dataset or experimental setup was evaluated?"
        );

        // Panel should close after selection
        expect(screen.queryByTestId("mobile-suggestions-panel")).toBeNull();
      });
    });

    it("scrolls smoothly on message append and instantly on document change", () => {
      const scrollSpy = vi.fn();
      window.HTMLElement.prototype.scrollIntoView = scrollSpy;

      const { rerender } = render(
        <ChatPanel
          docHash="doc1"
          documentStatus="ready"
          messages={[]}
        />
      );

      // Appending a new user message triggers smooth scroll
      rerender(
        <ChatPanel
          docHash="doc1"
          documentStatus="ready"
          messages={[
            { id: "1", role: "user", content: "Hello" },
          ]}
        />
      );
      expect(scrollSpy).toHaveBeenCalledWith({ behavior: "smooth" });

      // Switching docHash triggers instant scroll
      scrollSpy.mockClear();
      rerender(
        <ChatPanel
          docHash="doc2"
          documentStatus="ready"
          messages={[
            { id: "2", role: "assistant", content: "Welcome to doc2" },
          ]}
        />
      );
      expect(scrollSpy).toHaveBeenCalledWith({ behavior: "auto" });
    });

    it("a grounded answer shows a collapsed 'Sources (N)' line, and expanding it shows the page and passage", async () => {
      vi.mocked(streamChat).mockImplementation(async (_params, handlers) => {
        handlers.onToken("The core approach ");
        handlers.onToken("uses self-attention.");
        handlers.onSources([
          { page_number: 4, snippet: "Transformer models rely on self-attention." },
        ]);
        handlers.onDone();
      });

      render(<ChatPanel docHash={docHash} />);

      const textarea = screen.getByPlaceholderText(
        /ask (?:a|any) question about this paper/i
      );
      const sendButton = screen.getByRole("button", { name: /send message/i });

      fireEvent.change(textarea, {
        target: { value: "What is the architecture?" },
      });
      fireEvent.click(sendButton);

      await waitFor(() => {
        expect(screen.getByText("What is the architecture?")).toBeDefined();
        expect(
          screen.getByText("The core approach uses self-attention.")
        ).toBeDefined();
      });

      // Shows collapsed "Sources (1)" line by default
      const toggleButton = screen.getByRole("button", { name: "Sources (1)" });
      expect(toggleButton).toBeDefined();
      expect(toggleButton.getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByTestId("message-sources")).toBeNull();
      expect(screen.queryByText("Page 4")).toBeNull();
      expect(
        screen.queryByText("Transformer models rely on self-attention.")
      ).toBeNull();

      // Expanding the toggle sets aria-expanded to true and shows page and passage
      fireEvent.click(toggleButton);
      expect(toggleButton.getAttribute("aria-expanded")).toBe("true");
      expect(screen.getByTestId("message-sources")).toBeDefined();
      expect(screen.getByText("Page 4")).toBeDefined();
      expect(
        screen.getByText("Transformer models rely on self-attention.")
      ).toBeDefined();

      expect(streamChat).toHaveBeenCalledTimes(1);
    });

    it("shows the final answer evidence status and validated claim provenance", async () => {
      vi.mocked(streamChat).mockImplementation(async (_params, handlers) => {
        handlers.onToken("The model reports 91% accuracy.");
        handlers.onVerification?.({
          status: "fully_supported",
          claims: [
            {
              claim: "The model reports 91% accuracy.",
              support: "fully_supported",
              sources: [
                {
                  page_number: 7,
                  doc_hash: "a".repeat(64),
                  document_title: "Paper A",
                },
              ],
            },
          ],
        });
        handlers.onSources([
          { page_number: 7, snippet: "The model reports 91% accuracy." },
        ]);
        handlers.onDone();
      });

      render(<ChatPanel docHash={docHash} />);
      fireEvent.change(
        screen.getByPlaceholderText(/ask (?:a|any) question about this paper/i),
        { target: { value: "What accuracy was reported?" } }
      );
      fireEvent.click(screen.getByRole("button", { name: /send message/i }));

      const verification = await screen.findByTestId("answer-verification");
      expect(
        within(verification).getByText("Evidence check: Fully supported")
      ).toBeDefined();
      fireEvent.click(within(verification).getByText(/Evidence check:/i));
      expect(
        within(verification).getByText("The model reports 91% accuracy.")
      ).toBeDefined();
      expect(within(verification).getByText(/Paper A, page 7/)).toBeDefined();
    });

    it("a chat answer with two sources shows collapsed Sources (2), and expanding it shows page numbers and passages", async () => {
      vi.mocked(streamChat).mockImplementation(async (_params, handlers) => {
        handlers.onToken("Multi-head attention improves capacity.");
        handlers.onSources([
          { page_number: 3, snippet: "Self-attention operates across representation subspaces." },
          { page_number: 5, snippet: "Multi-head attention yields significant gains on translation." },
        ]);
        handlers.onDone();
      });

      render(<ChatPanel docHash={docHash} />);

      const textarea = screen.getByPlaceholderText(
        /ask (?:a|any) question about this paper/i
      );
      const sendButton = screen.getByRole("button", { name: /send message/i });

      fireEvent.change(textarea, { target: { value: "Explain multi-head attention" } });
      fireEvent.click(sendButton);

      await waitFor(() => {
        expect(
          screen.getByText("Multi-head attention improves capacity.")
        ).toBeDefined();
      });

      // No inline citation buttons like [1] or [2]
      expect(screen.queryByRole("button", { name: "Citation [1]" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Citation [2]" })).toBeNull();

      // Collapsed Sources (2) line
      const toggle = screen.getByRole("button", { name: "Sources (2)" });
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByTestId("message-sources")).toBeNull();

      // Expand toggle sets aria-expanded to true and reveals sources
      fireEvent.click(toggle);
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(screen.getByTestId("message-sources")).toBeDefined();
      expect(screen.getByText("Page 3")).toBeDefined();
      expect(
        screen.getByText("Self-attention operates across representation subspaces.")
      ).toBeDefined();
      expect(screen.getByText("Page 5")).toBeDefined();
      expect(
        screen.getByText("Multi-head attention yields significant gains on translation.")
      ).toBeDefined();
    });

    it("an answer with no sources shows no citation line", async () => {
      vi.mocked(streamChat).mockImplementation(async (_params, handlers) => {
        handlers.onToken("I cannot answer this from the text.");
        handlers.onSources([]);
        handlers.onDone();
      });

      render(<ChatPanel docHash={docHash} />);

      const textarea = screen.getByPlaceholderText(
        /ask (?:a|any) question about this paper/i
      );
      const sendButton = screen.getByRole("button", { name: /send message/i });

      fireEvent.change(textarea, { target: { value: "Unrelated question" } });
      fireEvent.click(sendButton);

      await waitFor(() => {
        expect(
          screen.getByText("I cannot answer this from the text.")
        ).toBeDefined();
      });

      expect(screen.queryByRole("button", { name: /sources/i })).toBeNull();
      expect(screen.queryByRole("button", { name: /citation/i })).toBeNull();
      expect(screen.queryByTestId("citation-block")).toBeNull();
      expect(screen.queryByTestId("message-sources")).toBeNull();
    });

    it("whitespace-only input does not call streamChat", () => {
      render(<ChatPanel docHash={docHash} />);

      const textarea = screen.getByPlaceholderText(
        /ask (?:a|any) question about this paper/i
      );
      const sendButton = screen.getByRole("button", { name: /send message/i });

      fireEvent.change(textarea, { target: { value: "   \n\t  " } });
      fireEvent.click(sendButton);

      expect(streamChat).not.toHaveBeenCalled();
    });

    it("input over 2000 characters is rejected", () => {
      render(<ChatPanel docHash={docHash} />);

      const textarea = screen.getByPlaceholderText(
        /ask (?:a|any) question about this paper/i
      );
      const sendButton = screen.getByRole("button", { name: /send message/i });

      const longMessage = "a".repeat(2001);
      fireEvent.change(textarea, { target: { value: longMessage } });
      fireEvent.click(sendButton);

      expect(streamChat).not.toHaveBeenCalled();
      expect(
        screen.getByText("Message exceeds maximum length of 2000 characters.")
      ).toBeDefined();
    });

    it("mocked onError shows error in message list and keeps the input value", async () => {
      vi.mocked(streamChat).mockImplementation(async (_params, handlers) => {
        handlers.onError("Connection lost while streaming tokens.");
      });

      render(<ChatPanel docHash={docHash} />);

      const textarea = screen.getByPlaceholderText(
        /ask (?:a|any) question about this paper/i
      ) as HTMLTextAreaElement;
      const sendButton = screen.getByRole("button", { name: /send message/i });

      const originalQuestion = "What were the baseline models?";
      fireEvent.change(textarea, { target: { value: originalQuestion } });
      fireEvent.click(sendButton);

      await waitFor(() => {
        expect(screen.getByTestId("chat-error")).toBeDefined();
        expect(
          screen.getByText("Connection lost while streaming tokens.")
        ).toBeDefined();
      });

      expect(textarea.value).toBe(originalQuestion);
    });

    it("stop button aborts the signal passed to streamChat", async () => {
      let passedSignal: AbortSignal | undefined;

      vi.mocked(streamChat).mockImplementation(
        async (_params, handlers, signal) => {
          passedSignal = signal;
          handlers.onToken("Starting generated text...");
          return new Promise<void>((resolve) => {
            signal?.addEventListener("abort", () => {
              resolve();
            });
          });
        }
      );

      render(<ChatPanel docHash={docHash} />);

      const textarea = screen.getByPlaceholderText(
        /ask (?:a|any) question about this paper/i
      );
      const sendButton = screen.getByRole("button", { name: /send message/i });

      fireEvent.change(textarea, { target: { value: "Explain the dataset" } });
      fireEvent.click(sendButton);

      await waitFor(() => {
        expect(screen.getByText("Starting generated text...")).toBeDefined();
        expect(screen.getByLabelText("Stop generation")).toBeDefined();
      });

      const stopButton = screen.getByLabelText("Stop generation");
      fireEvent.click(stopButton);

      expect(passedSignal?.aborted).toBe(true);
      expect(screen.getByText("Starting generated text...")).toBeDefined();
    });
  });

  describe("Workspace Responsive Layout (Home)", () => {
    const mockUploadResult = {
      doc_hash: "b".repeat(64),
      filename: "test-transformer.pdf",
      size_bytes: 4096,
      page_count: 8,
      chunk_count: 24,
    };

    const mockSummary: SummaryResponse = {
      header: {
        title: "Attention Mechanism Title",
        authors: "Authors List",
        abstract: "Abstract content",
      },
      title_authors_abstract: "Attention Mechanism Title",
      problem_statement: "Attention Problem",
      methodology: "Attention Methodology",
      key_results: "Attention Key Results",
      conclusion: "Attention Conclusion",
    };

    beforeEach(() => {
      vi.mocked(uploadPdf).mockResolvedValue(mockUploadResult);
      vi.mocked(getSummary).mockResolvedValue(mockSummary);
    });

    it("keeps one transcript when adding and checking papers, then saves and restores every turn", async () => {
      const secondPaper = { ...mockUploadResult, doc_hash: "c".repeat(64), filename: "second-paper.pdf" };
      const workspace = {
        id: "scope-regression", name: "Paper review", document_hashes: [mockUploadResult.doc_hash],
        selected_document_hashes: [mockUploadResult.doc_hash], active_document_hash: mockUploadResult.doc_hash,
        paper_titles: [mockUploadResult.filename], updated_at: "2026-12-09T00:00:00Z", persona: "reader" as const,
        messages: [{ id: "earlier-answer", role: "assistant" as const, content: "An earlier saved answer.", sources: [], scope_document_hashes: [mockUploadResult.doc_hash] }],
      };
      vi.mocked(listDocuments).mockResolvedValue([mockUploadResult]);
      vi.mocked(listWorkspaces).mockResolvedValue([workspace]);
      vi.mocked(getWorkspace).mockResolvedValue(workspace);
      vi.mocked(updateWorkspace).mockResolvedValue(workspace);
      vi.mocked(uploadPdf).mockResolvedValue(secondPaper);
      let finish!: () => void;
      vi.mocked(streamChat).mockImplementationOnce(async (_params, handlers) => new Promise<void>(resolve => {
        handlers.onToken("Answer started ");
        finish = () => { handlers.onToken("and finished."); handlers.onDone(); resolve(); };
      })).mockImplementation(async (_params, handlers) => { handlers.onToken("Comparison answer."); handlers.onDone(); });

      const view = render(<Home />);
      await screen.findByTestId("desktop-workspace");
      fireEvent.click(screen.getByRole("button", { name: "Research history" }));
      fireEvent.click(await screen.findByText("Paper review"));
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Research history" })).toBeNull());
      const chat = within(screen.getByTestId("desktop-chat-panel"));
      const send = (text: string) => {
        fireEvent.change(chat.getByRole("textbox"), { target: { value: text } });
        fireEvent.click(chat.getByRole("button", { name: /send message/i }));
      };
      send("First question");
      await chat.findByText("Answer started");
      fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["pdf"], "second-paper.pdf", { type: "application/pdf" })] } });
      const sources = within(screen.getByTestId("desktop-source-panel"));
      fireEvent.click(await sources.findByRole("checkbox", { name: "Include second-paper.pdf in chat" }));
      expect(chat.getByText("An earlier saved answer.")).toBeDefined();
      expect(chat.getByText("First question")).toBeDefined();
      await act(async () => finish());
      expect(chat.getByText("Answer started and finished.")).toBeDefined();
      expect(chat.getAllByText("Earlier paper selection · 1 paper").length).toBeGreaterThan(0);
      send("Compare both papers");
      await chat.findByText("Comparison answer.");
      expect(vi.mocked(streamChat).mock.calls[1][0].doc_hashes).toEqual([mockUploadResult.doc_hash, secondPaper.doc_hash]);
      fireEvent.click(sources.getByRole("checkbox", { name: "Include second-paper.pdf in chat" }));
      expect(chat.getByText("Comparison answer.")).toBeDefined();
      expect(chat.getByText("An earlier saved answer.")).toBeDefined();
      await waitFor(() => {
        const payload = vi.mocked(updateWorkspace).mock.lastCall?.[1];
        expect(payload?.selected_document_hashes).toEqual([mockUploadResult.doc_hash]);
        expect(payload?.messages).toHaveLength(5);
      }, { timeout: 2500 });
      const payload = vi.mocked(updateWorkspace).mock.lastCall![1];
      expect(payload.messages[2].scope_document_hashes).toEqual([mockUploadResult.doc_hash]);
      expect(payload.messages[4].scope_document_hashes).toEqual([mockUploadResult.doc_hash, secondPaper.doc_hash]);
      view.unmount();
      vi.mocked(listDocuments).mockResolvedValue([mockUploadResult, secondPaper]);
      vi.mocked(getWorkspace).mockResolvedValue({ ...workspace, ...payload, messages: payload.messages });
      render(<Home />);
      await screen.findByTestId("desktop-workspace");
      fireEvent.click(screen.getByRole("button", { name: "Research history" }));
      fireEvent.click(await screen.findByText("Paper review"));
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Research history" })).toBeNull());
      const restored = within(screen.getByTestId("desktop-chat-panel"));
      expect(restored.getByText("An earlier saved answer.")).toBeDefined();
      expect(restored.getByText("Answer started and finished.")).toBeDefined();
      expect(restored.getByText("Comparison answer.")).toBeDefined();
    });

    it("restores History without local files and views every original PDF", async () => {
      const papers = Array.from({ length: 5 }, (_, index) => ({
        ...mockUploadResult, doc_hash: String(index + 1).repeat(64), filename: `restored-${index + 1}.pdf`,
      }));
      const workspace = {
        id: "history-five", name: "Five paper review", document_hashes: papers.map(p => p.doc_hash),
        selected_document_hashes: papers.map(p => p.doc_hash), active_document_hash: papers[0].doc_hash,
        paper_titles: papers.map(p => p.filename), updated_at: "2026-12-09T00:00:00Z",
        messages: [{ id: "saved-citation", role: "assistant" as const, content: "Evidence from the second paper.", sources: [{ doc_hash: papers[1].doc_hash, page_number: 7, snippet: "A saved passage from page seven." }], scope_document_hashes: papers.map(p => p.doc_hash) }], persona: "reader" as const,
      };
      vi.mocked(listDocuments).mockResolvedValue(papers);
      vi.mocked(listWorkspaces).mockResolvedValue([workspace]);
      vi.mocked(getWorkspace).mockResolvedValue(workspace);
      vi.mocked(updateWorkspace).mockResolvedValue(workspace);
      vi.mocked(getDocumentPdf).mockResolvedValue(new Blob(["%PDF-1.4"], { type: "application/pdf" }));
      URL.createObjectURL = vi.fn(() => "blob:restored-original");
      URL.revokeObjectURL = vi.fn();

      render(<Home />);
      await screen.findByTestId("desktop-workspace");
      fireEvent.click(screen.getByRole("button", { name: "Research history" }));
      fireEvent.click(await screen.findByText("Five paper review"));
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Research history" })).toBeNull());
      const sources = within(screen.getByTestId("desktop-source-panel"));
      for (const paper of papers) {
        fireEvent.click(sources.getByRole("button", { name: `View PDF: ${paper.filename}` }));
        await screen.findByLabelText("PDF Document Preview");
        await waitFor(() => expect(getDocumentPdf).toHaveBeenLastCalledWith(paper.doc_hash, expect.any(AbortSignal)));
        expect(within(screen.getByRole("dialog", { name: "Original PDF Document" })).getByRole("heading", { name: paper.filename })).toBeDefined();
        fireEvent.click(screen.getByRole("button", { name: "Close" }));
      }
      expect(uploadPdf).not.toHaveBeenCalled();
      expect(URL.revokeObjectURL).toHaveBeenCalledTimes(5);
      const chat = within(screen.getByTestId("desktop-chat-panel"));
      fireEvent.click(chat.getByRole("button", { name: "Sources (1)" }));
      fireEvent.click(chat.getByRole("button", { name: "Page 7" }));
      await waitFor(() => expect(screen.getByLabelText("PDF Document Preview").getAttribute("data")).toBe("blob:restored-original#page=7"));
      expect(getDocumentPdf).toHaveBeenLastCalledWith(papers[1].doc_hash, expect.any(AbortSignal));
      fireEvent.change(screen.getByLabelText("Paper to view"), { target: { value: papers[2].doc_hash } });
      await waitFor(() => expect(screen.getByLabelText("PDF Document Preview").getAttribute("data")).toBe("blob:restored-original"));
      expect(getDocumentPdf).toHaveBeenLastCalledWith(papers[2].doc_hash, expect.any(AbortSignal));
    });

    it("ignores a stale summary after switching papers", async () => {
      let resolveFirst!: (summary: SummaryResponse) => void;
      let resolveSecond!: (summary: SummaryResponse) => void;
      const firstSummary = new Promise<SummaryResponse>((resolve) => {
        resolveFirst = resolve;
      });
      const secondSummary = new Promise<SummaryResponse>((resolve) => {
        resolveSecond = resolve;
      });
      const secondUpload = {
        ...mockUploadResult,
        doc_hash: "c".repeat(64),
        filename: "second-paper.pdf",
      };
      vi.mocked(uploadPdf)
        .mockResolvedValueOnce(mockUploadResult)
        .mockResolvedValueOnce(secondUpload);
      vi.mocked(getSummary)
        .mockReturnValueOnce(firstSummary)
        .mockReturnValueOnce(secondSummary);

      render(<Home />);
      await screen.findByTestId("desktop-workspace");
      const firstFile = new File(["first"], "first.pdf", {
        type: "application/pdf",
      });
      fireEvent.change(document.querySelector('input[type="file"]')!, {
        target: { files: [firstFile] },
      });
      await screen.findAllByText("test-transformer.pdf");
      fireEvent.click(screen.getAllByText("Add another paper")[0]);

      const secondFile = new File(["second"], "second.pdf", {
        type: "application/pdf",
      });
      fireEvent.change(document.querySelector('input[type="file"]')!, {
        target: { files: [secondFile] },
      });
      await screen.findAllByText("second-paper.pdf");

      resolveSecond({ ...mockSummary, header: { ...mockSummary.header, title: "Second Summary" } });
      await screen.findAllByText("Second Summary");
      resolveFirst({ ...mockSummary, header: { ...mockSummary.header, title: "Stale First Summary" } });

      await waitFor(() => {
        expect(screen.queryByText("Stale First Summary")).toBeNull();
      });
      expect(vi.mocked(getSummary).mock.calls[0][1]?.aborted).toBe(true);
    });

    it("desktop layout renders all three panels when window.matchMedia reports a wide viewport", async () => {
      mockMatchMedia(true);

      render(<Home />);
      await screen.findByTestId("desktop-workspace");

      // Perform upload to transition to workspace
      const file = new File(["pdf content"], "test-transformer.pdf", {
        type: "application/pdf",
      });
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(input, { target: { files: [file] } });

      await waitFor(() => {
        expect(screen.getByTestId("desktop-workspace")).toBeDefined();
        expect(screen.getByTestId("desktop-source-panel")).toBeDefined();
        expect(screen.getByTestId("desktop-chat-panel")).toBeDefined();
        expect(screen.getByTestId("desktop-studio-panel")).toBeDefined();
      });

      // Mobile tab bar should not be in the desktop workspace container
      const desktopWorkspace = screen.getByTestId("desktop-workspace");
      expect(within(desktopWorkspace).queryByRole("tablist", { name: "Workspace tabs" })).toBeNull();
    });

    it("mobile tab bar renders three tabs, and selecting Studio shows the summary", async () => {
      mockMatchMedia(false);

      render(<Home />);
      await screen.findByTestId("mobile-workspace");

      const file = new File(["pdf content"], "test-transformer.pdf", {
        type: "application/pdf",
      });
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(input, { target: { files: [file] } });

      await waitFor(() => {
        expect(screen.getByTestId("mobile-workspace")).toBeDefined();
      });

      const tabList = screen.getByRole("tablist", { name: "Workspace tabs" });
      expect(tabList).toBeDefined();

      const tabs = within(tabList).getAllByRole("tab");
      expect(tabs).toHaveLength(3);
      expect(tabs[0].textContent).toContain("Source");
      expect(tabs[1].textContent).toContain("Chat");
      expect(tabs[2].textContent).toContain("Summary");

      // Chat is default tab after upload
      expect(tabs[1].getAttribute("aria-selected")).toBe("true");

      // Select Studio tab
      fireEvent.click(tabs[2]);
      expect(tabs[2].getAttribute("aria-selected")).toBe("true");

      // Summary should now be visible in Studio view scoped to mobile workspace
      await waitFor(() => {
        const mobileWorkspace = screen.getByTestId("mobile-workspace");
        expect(within(mobileWorkspace).getByTestId("studio-panel")).toBeDefined();
        expect(within(mobileWorkspace).getByText("Attention Mechanism Title")).toBeDefined();
      });
    });

    it("mobile tabs respond to keyboard arrow navigation", async () => {
      mockMatchMedia(false);

      render(<Home />);
      await screen.findByTestId("mobile-workspace");

      const file = new File(["pdf content"], "test-transformer.pdf", {
        type: "application/pdf",
      });
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(input, { target: { files: [file] } });

      await waitFor(() => {
        expect(screen.getByTestId("mobile-workspace")).toBeDefined();
      });

      const tabList = screen.getByRole("tablist", { name: "Workspace tabs" });
      const tabs = within(tabList).getAllByRole("tab");
      // Initial tab is chat (index 1)
      expect(tabs[1].getAttribute("aria-selected")).toBe("true");

      // Press ArrowRight -> moves to Studio (index 2)
      fireEvent.keyDown(tabs[1], { key: "ArrowRight" });
      expect(tabs[2].getAttribute("aria-selected")).toBe("true");

      // Press ArrowRight again -> wraps around to Source (index 0)
      fireEvent.keyDown(tabs[2], { key: "ArrowRight" });
      expect(tabs[0].getAttribute("aria-selected")).toBe("true");

      // Press ArrowLeft -> wraps back to Studio (index 2)
      fireEvent.keyDown(tabs[0], { key: "ArrowLeft" });
      expect(tabs[2].getAttribute("aria-selected")).toBe("true");
    });

    it("switching tabs and starting another upload keeps the current scoped conversation", async () => {
      mockMatchMedia(false);

      vi.mocked(streamChat).mockImplementation(async (_params, handlers) => {
        handlers.onToken("The core approach ");
        handlers.onToken("uses self-attention.");
        handlers.onSources([
          { page_number: 4, snippet: "Transformer models rely on self-attention." },
        ]);
        handlers.onDone();
      });

      render(<Home />);
      await screen.findByTestId("mobile-workspace");

      // Upload file
      const file = new File(["pdf content"], "test-transformer.pdf", {
        type: "application/pdf",
      });
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(input, { target: { files: [file] } });

      await waitFor(() => {
        expect(screen.getByTestId("mobile-workspace")).toBeDefined();
      });

      const mobileChatContainer = screen.getByTestId("mobile-chat-container");
      expect(mobileChatContainer.className).not.toContain("hidden");

      // Send a chat message in the mobile chat panel
      const textarea = within(mobileChatContainer).getByPlaceholderText(
        /ask (?:a|any) question about this paper/i
      );
      const sendButton = within(mobileChatContainer).getByRole("button", {
        name: /send message/i,
      });

      fireEvent.change(textarea, {
        target: { value: "What is the architecture?" },
      });
      fireEvent.click(sendButton);

      await waitFor(() => {
        expect(
          within(mobileChatContainer).getByText("What is the architecture?")
        ).toBeDefined();
        expect(
          within(mobileChatContainer).getByText("The core approach uses self-attention.")
        ).toBeDefined();
        expect(
          within(mobileChatContainer).getByRole("button", { name: "Sources (1)" })
        ).toBeDefined();
      });

      // Expand citation
      const toggle = within(mobileChatContainer).getByRole("button", { name: "Sources (1)" });
      fireEvent.click(toggle);
      expect(within(mobileChatContainer).getByText("Page 4")).toBeDefined();
      expect(
        within(mobileChatContainer).getByText("Transformer models rely on self-attention.")
      ).toBeDefined();

      // Switch to Summary tab (tab index 2)
      const workspaceTabList = screen.getByRole("tablist", { name: "Workspace tabs" });
      const tabs = within(workspaceTabList).getAllByRole("tab");
      fireEvent.click(tabs[2]);

      // Chat container should now be hidden via className, but remain mounted in DOM
      expect(screen.getByTestId("mobile-chat-container").className).toContain("hidden");
      expect(screen.getByTestId("mobile-studio-container").className).not.toContain("hidden");

      // Switch back to Chat tab (tab index 1)
      fireEvent.click(tabs[1]);
      expect(screen.getByTestId("mobile-chat-container").className).not.toContain("hidden");

      // Confirm every message and citation is still there
      expect(
        within(mobileChatContainer).getByText("What is the architecture?")
      ).toBeDefined();
      expect(
        within(mobileChatContainer).getByText("The core approach uses self-attention.")
      ).toBeDefined();
      expect(within(mobileChatContainer).getByText("Page 4")).toBeDefined();
      expect(
        within(mobileChatContainer).getByText("Transformer models rely on self-attention.")
      ).toBeDefined();

      // Starting another upload keeps the existing paper and its scoped conversation.
      fireEvent.click(tabs[0]);
      const resetBtn = within(screen.getByTestId("mobile-workspace")).getByRole("button", {
        name: /add another paper/i,
      });
      fireEvent.click(resetBtn);

      expect(screen.getAllByText("What is the architecture?").length).toBeGreaterThan(0);
    });

    it("an in-flight streamed answer keeps streaming while the chat panel is hidden", async () => {
      mockMatchMedia(false);

      let emitToken2: () => void = () => {};
      let finishStream: () => void = () => {};

      vi.mocked(streamChat).mockImplementation(async (_params, handlers) => {
        handlers.onToken("First token. ");
        emitToken2 = () => {
          handlers.onToken("Second in-flight token.");
          handlers.onSources([
            { page_number: 7, snippet: "In-flight citation snippet." },
          ]);
        };
        finishStream = () => {
          handlers.onDone();
        };
      });

      render(<Home />);
      await screen.findByTestId("mobile-workspace");

      // Upload file
      const file = new File(["pdf content"], "test-transformer.pdf", {
        type: "application/pdf",
      });
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(input, { target: { files: [file] } });

      await waitFor(() => {
        expect(screen.getByTestId("mobile-workspace")).toBeDefined();
      });

      const mobileChatContainer = screen.getByTestId("mobile-chat-container");
      const textarea = within(mobileChatContainer).getByPlaceholderText(
        /ask (?:a|any) question about this paper/i
      );
      const sendButton = within(mobileChatContainer).getByRole("button", {
        name: /send message/i,
      });

      fireEvent.change(textarea, {
        target: { value: "Stream test question" },
      });
      fireEvent.click(sendButton);

      await waitFor(() => {
        expect(within(mobileChatContainer).getByText("First token.")).toBeDefined();
      });

      // Switch views to Summary while stream is in-flight
      const workspaceTabList = screen.getByRole("tablist", { name: "Workspace tabs" });
      const tabs = within(workspaceTabList).getAllByRole("tab");
      fireEvent.click(tabs[2]); // Summary tab
      expect(screen.getByTestId("mobile-chat-container").className).toContain("hidden");

      // In-flight stream emits second token, sources, and completes while hidden
      emitToken2();
      finishStream();

      // Switch back to Chat view
      fireEvent.click(tabs[1]);
      expect(screen.getByTestId("mobile-chat-container").className).not.toContain("hidden");

      // Confirm streamed answer and citation were not dropped
      await waitFor(() => {
        expect(
          within(mobileChatContainer).getByText("First token. Second in-flight token.")
        ).toBeDefined();
        expect(
          within(mobileChatContainer).getByRole("button", { name: "Sources (1)" })
        ).toBeDefined();
      });
    });
  });

  describe("ThemeToggle", () => {
    beforeEach(() => {
      localStorage.clear();
      document.documentElement.classList.remove("dark");
    });

    it("toggles theme and updates document.documentElement class and localStorage", () => {
      render(<ThemeToggle />);

      const toggleBtn = screen.getByRole("button", {
        name: /switch to dark mode/i,
      });
      expect(toggleBtn).toBeDefined();

      fireEvent.click(toggleBtn);

      expect(document.documentElement.classList.contains("dark")).toBe(true);
      expect(localStorage.getItem("theme")).toBe("dark");

      const lightBtn = screen.getByRole("button", {
        name: /switch to light mode/i,
      });
      fireEvent.click(lightBtn);

      expect(document.documentElement.classList.contains("dark")).toBe(false);
      expect(localStorage.getItem("theme")).toBe("light");
    });
  });

  describe("HeaderSecondaryActions", () => {
    it("opens mobile actions and closes them with Escape", () => {
      render(<HeaderSecondaryActions />);
      const more = screen.getByRole("button", { name: "More actions" });

      fireEvent.click(more);
      expect(more.getAttribute("aria-expanded")).toBe("true");
      expect(screen.getByRole("menu")).toBeDefined();

      fireEvent.keyDown(document, { key: "Escape" });
      expect(more.getAttribute("aria-expanded")).toBe("false");
    });
  });

  describe("PwaInstallControl", () => {
    it("shows browser installation guidance when no native prompt is available", () => {
      render(<PwaInstallControl />);
      fireEvent.click(screen.getByRole("button", { name: "Install app" }));
      expect(screen.getByRole("dialog", { name: "Install Research Assistant" })).toBeDefined();
      expect(screen.getByText(/Add to Home screen/i)).toBeDefined();
    });
  });

  describe("ExportButton", () => {
    it("disabled with the visible reason when there is no summary", () => {
      render(<ExportButton docHash={null} messages={[]} />);
      const btn = screen.getByRole("button", { name: /export/i }) as HTMLButtonElement;
      expect(btn.disabled).toBe(true);
      expect(screen.getByText("Upload a paper first.")).toBeDefined();
    });

    it("enabled when a summary docHash is present", () => {
      render(<ExportButton docHash={"a".repeat(64)} messages={[]} />);
      const btn = screen.getByRole("button", { name: /export/i }) as HTMLButtonElement;
      expect(btn.disabled).toBe(false);
      expect(screen.queryByText("Upload a paper first.")).toBeNull();
    });

    it("clicking calls exportReport once with the document hash and at most 200 messages", async () => {
      vi.mocked(exportReport).mockResolvedValueOnce({
        blob: new Blob(["docx data"]),
        filename: "mitra-report-12345678.docx",
      });

      const manyMessages = Array.from({ length: 250 }, (_, i) => ({
        role: "user" as const,
        text: `Message ${i}`,
        sources: [],
      }));

      const docHash = "1234567890abcdef".repeat(4);
      render(<ExportButton docHash={docHash} messages={manyMessages} />);

      const btn = screen.getByRole("button", { name: /export/i });
      fireEvent.click(btn);

      await waitFor(() => {
        expect(exportReport).toHaveBeenCalledTimes(1);
      });

      const [calledHash, calledMessages] = vi.mocked(exportReport).mock.calls[0];
      expect(calledHash).toBe(docHash);
      expect(calledMessages).toBeDefined();
      expect(calledMessages!.length).toBeLessThanOrEqual(200);
      expect(calledMessages!.length).toBe(200);
    });

    it("the download starts, using the filename from the response", async () => {
      const mockBlob = new Blob(["docx data"]);
      vi.mocked(exportReport).mockResolvedValueOnce({
        blob: mockBlob,
        filename: "mitra-report-abcdef12.docx",
      });

      const createObjectURLMock = vi.fn().mockReturnValue("blob:http://localhost/test-uuid");
      const revokeObjectURLMock = vi.fn();
      window.URL.createObjectURL = createObjectURLMock;
      window.URL.revokeObjectURL = revokeObjectURLMock;

      const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click");

      render(<ExportButton docHash={"a".repeat(64)} messages={[]} />);
      const btn = screen.getByRole("button", { name: /export/i });
      fireEvent.click(btn);

      await waitFor(() => {
        expect(createObjectURLMock).toHaveBeenCalledWith(mockBlob);
        expect(clickSpy).toHaveBeenCalledTimes(1);
        expect(revokeObjectURLMock).toHaveBeenCalledWith("blob:http://localhost/test-uuid");
      });

      clickSpy.mockRestore();
    });

    it("a 404 shows its error text", async () => {
      vi.mocked(exportReport).mockRejectedValueOnce(
        new ApiError(404, "Document not found. Upload the PDF first.")
      );

      render(<ExportButton docHash={"a".repeat(64)} messages={[]} />);
      const btn = screen.getByRole("button", { name: /export/i });
      fireEvent.click(btn);

      await waitFor(() => {
        expect(screen.getByText("Document not found. Upload the PDF first.")).toBeDefined();
      });
    });

    it("the button is disabled while the request runs", async () => {
      let resolvePromise!: (val: { blob: Blob; filename: string }) => void;
      const pendingPromise = new Promise<{ blob: Blob; filename: string }>((resolve) => {
        resolvePromise = resolve;
      });
      vi.mocked(exportReport).mockReturnValueOnce(pendingPromise);

      render(<ExportButton docHash={"a".repeat(64)} messages={[]} />);
      const btn = screen.getByRole("button", { name: /export/i });
      fireEvent.click(btn);

      await waitFor(() => {
        const preparingBtn = screen.getByRole("button", { name: /preparing file/i }) as HTMLButtonElement;
        expect(preparingBtn.disabled).toBe(true);
        expect(screen.getByText("Preparing file")).toBeDefined();
      });

      resolvePromise({ blob: new Blob(["done"]), filename: "mitra-report.docx" });
      await waitFor(() => {
        expect(screen.getByRole("button", { name: /export/i })).toBeDefined();
      });
    });

    it("window.print is never called", async () => {
      window.print = vi.fn();
      vi.mocked(exportReport).mockResolvedValueOnce({
        blob: new Blob(["docx data"]),
        filename: "mitra-report-test.docx",
      });

      render(<ExportButton docHash={"a".repeat(64)} messages={[]} />);
      const btn = screen.getByRole("button", { name: /export/i });
      fireEvent.click(btn);

      await waitFor(() => {
        expect(exportReport).toHaveBeenCalledTimes(1);
      });

      expect(window.print).not.toHaveBeenCalled();
    });
  });

  describe("Authentication & Session Management", () => {
    it("sign-in tab is the default", () => {
      render(<AuthPanel onSuccess={vi.fn()} />);

      const signInTab = screen.getByRole("tab", { name: "Sign in" });
      const signUpTab = screen.getByRole("tab", { name: "Sign up" });

      expect(signInTab.getAttribute("aria-selected")).toBe("true");
      expect(signUpTab.getAttribute("aria-selected")).toBe("false");
      expect(screen.getByRole("button", { name: "Sign in" })).toBeDefined();
      expect(screen.queryByLabelText("Confirm password")).toBeNull();
    });

    it("mismatched passwords on sign-up show 'Passwords do not match.' without calling the API", async () => {
      const onSuccess = vi.fn();
      render(<AuthPanel onSuccess={onSuccess} />);

      // Switch to sign up tab
      fireEvent.click(screen.getByRole("tab", { name: "Sign up" }));
      expect(screen.getByLabelText("Confirm password")).toBeDefined();

      fireEvent.change(screen.getByLabelText("Email"), {
        target: { value: "test@example.com" },
      });
      fireEvent.change(screen.getByLabelText("Password"), {
        target: { value: "SecretPassword123" },
      });
      fireEvent.change(screen.getByLabelText("Confirm password"), {
        target: { value: "DifferentSecret456" },
      });

      fireEvent.click(screen.getByRole("button", { name: "Continue to research profile" }));

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain("Passwords do not match.");
      expect(signUp).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
    });

    it("a 401 from sign-in shows 'Email or password is incorrect.'", async () => {
      vi.mocked(signIn).mockRejectedValueOnce(
        new ApiError(401, "Email or password is incorrect.")
      );

      render(<AuthPanel onSuccess={vi.fn()} />);

      fireEvent.change(screen.getByLabelText("Email"), {
        target: { value: "wrong@example.com" },
      });
      fireEvent.change(screen.getByLabelText("Password"), {
        target: { value: "WrongPass123" },
      });

      fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain("Email or password is incorrect.");
    });

    it("a 429 shows the rate-limit message", async () => {
      vi.mocked(signIn).mockRejectedValueOnce(
        new ApiError(429, "Too many attempts. Try again in a few minutes.")
      );

      render(<AuthPanel onSuccess={vi.fn()} />);

      fireEvent.change(screen.getByLabelText("Email"), {
        target: { value: "rate@example.com" },
      });
      fireEvent.change(screen.getByLabelText("Password"), {
        target: { value: "AnyPassword123" },
      });

      fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain(
        "Too many attempts. Try again in a few minutes."
      );
    });

    it("focus moves to the first error on failure", async () => {
      render(<AuthPanel onSuccess={vi.fn()} />);

      fireEvent.click(screen.getByRole("tab", { name: "Sign up" }));
      fireEvent.change(screen.getByLabelText("Email"), {
        target: { value: "test@example.com" },
      });
      fireEvent.change(screen.getByLabelText("Password"), {
        target: { value: "Secret123" },
      });
      fireEvent.change(screen.getByLabelText("Confirm password"), {
        target: { value: "Mismatch123" },
      });

      fireEvent.click(screen.getByRole("button", { name: "Continue to research profile" }));

      const alert = await screen.findByRole("alert");
      await waitFor(() => {
        expect(document.activeElement).toBe(alert);
      });
    });

    it("creates an account with the optional research profile", async () => {
      const user = { id: "user-1", email: "ada@example.com", display_name: "Ada" };
      vi.mocked(signUp).mockResolvedValueOnce(user);
      const onSuccess = vi.fn();
      render(<AuthPanel onSuccess={onSuccess} />);

      fireEvent.click(screen.getByRole("tab", { name: "Sign up" }));
      fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "Ada" } });
      fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ada@example.com" } });
      fireEvent.change(screen.getByLabelText("Password"), { target: { value: "SecretPassword123" } });
      fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "SecretPassword123" } });
      fireEvent.click(screen.getByRole("button", { name: "Continue to research profile" }));
      fireEvent.change(screen.getByLabelText("Role"), { target: { value: "researcher" } });
      fireEvent.change(screen.getByLabelText("Research interests"), { target: { value: "AI, Education" } });
      fireEvent.click(screen.getByRole("button", { name: "Create account" }));

      await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(user));
      expect(signUp).toHaveBeenCalledWith("ada@example.com", "SecretPassword123", expect.objectContaining({
        display_name: "Ada",
        role: "researcher",
        research_interests: ["AI", "Education"],
      }));
      expect(signIn).not.toHaveBeenCalled();
    });

    it("can skip the optional research profile", async () => {
      const user = { id: "user-2", email: "sam@example.com", display_name: "Sam" };
      vi.mocked(signUp).mockResolvedValueOnce(user);
      render(<AuthPanel onSuccess={vi.fn()} />);

      fireEvent.click(screen.getByRole("tab", { name: "Sign up" }));
      fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "Sam" } });
      fireEvent.change(screen.getByLabelText("Email"), { target: { value: "sam@example.com" } });
      fireEvent.change(screen.getByLabelText("Password"), { target: { value: "SecretPassword123" } });
      fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "SecretPassword123" } });
      fireEvent.click(screen.getByRole("button", { name: "Continue to research profile" }));
      fireEvent.click(screen.getByRole("button", { name: "Skip and create account" }));

      await waitFor(() => expect(signUp).toHaveBeenCalledWith(
        "sam@example.com",
        "SecretPassword123",
        expect.objectContaining({
          role: null,
          institution: null,
          research_interests: [],
          preferred_language: null,
        })
      ));
    });

    it("the submit button is disabled while the request runs", async () => {
      let resolvePromise: (value: { id: string; email: string }) => void;
      const pendingPromise = new Promise<{ id: string; email: string }>(
        (resolve) => {
          resolvePromise = resolve;
        }
      );
      vi.mocked(signIn).mockReturnValueOnce(pendingPromise);

      render(<AuthPanel onSuccess={vi.fn()} />);

      fireEvent.change(screen.getByLabelText("Email"), {
        target: { value: "wait@example.com" },
      });
      fireEvent.change(screen.getByLabelText("Password"), {
        target: { value: "Pass123456" },
      });

      const submitBtn = screen.getByRole("button", { name: "Sign in" }) as HTMLButtonElement;
      fireEvent.click(submitBtn);

      await waitFor(() => {
        const btn = screen.getByRole("button", { name: /signing in/i }) as HTMLButtonElement;
        expect(btn.disabled).toBe(true);
      });

      resolvePromise!({ id: "user-1", email: "wait@example.com" });
    });

    it("on load with a valid session, the workspace shows; without one, the sign-in page shows", async () => {
      // 1. Valid session
      vi.mocked(getMe).mockResolvedValueOnce({
        id: "user-valid",
        email: "valid@example.com",
      });

      const { unmount } = render(<Home />);
      const desktopWorkspace = await screen.findByTestId("desktop-workspace");
      expect(desktopWorkspace).toBeDefined();
      expect(screen.queryByTestId("auth-page")).toBeNull();
      unmount();

      // 2. Without valid session (401)
      vi.mocked(getMe).mockRejectedValueOnce(
        new ApiError(401, "Not authenticated")
      );

      render(<Home />);
      const authPage = await screen.findByTestId("auth-page");
      expect(authPage).toBeDefined();
      expect(screen.queryByTestId("desktop-workspace")).toBeNull();
    });

    it("sign-out returns to the sign-in page via avatar menu", async () => {
      vi.mocked(getMe).mockResolvedValueOnce({
        id: "user-1",
        email: "logged_in@example.com",
      });
      vi.mocked(signOut).mockResolvedValueOnce({ status: "ok" });

      render(<Home />);
      expect(await screen.findByTestId("desktop-workspace")).toBeDefined();

      const avatar = await screen.findByTestId("profile-avatar");
      fireEvent.click(avatar);

      const menuEmail = await screen.findByTestId("profile-menu-email");
      expect(menuEmail.textContent).toBe("logged_in@example.com");

      const signOutBtn = await screen.findByTestId("menu-item-sign-out");
      fireEvent.click(signOutBtn);

      await waitFor(() => {
        expect(screen.getByTestId("auth-page")).toBeDefined();
      });
      expect(screen.queryByTestId("desktop-workspace")).toBeNull();
    });

    it("top bar has no standalone Sign out button or email display", async () => {
      vi.mocked(getMe).mockResolvedValueOnce({
        id: "user-1",
        email: "logged_in@example.com",
      });

      render(<Home />);
      expect(await screen.findByTestId("desktop-workspace")).toBeDefined();

      expect(screen.queryByTestId("sign-out-btn")).toBeNull();
      expect(screen.queryByTestId("user-email-display")).toBeNull();
      expect(screen.queryByTestId("user-session-controls")).toBeNull();
    });
  });

  describe("Profile and Password Change", () => {
    it("initials come from the name when set, otherwise from the email", async () => {
      // 1. When display_name is set
      const { unmount } = render(
        <ProfileMenu
          user={{
            id: "user-1",
            email: "ada@example.com",
            display_name: "Ada Lovelace",
          }}
        />
      );

      const avatar = screen.getByTestId("profile-avatar");
      await waitFor(() => {
        expect(avatar.textContent).toBe("AL");
      });
      unmount();

      // 2. When display_name is null/unset
      render(
        <ProfileMenu
          user={{
            id: "user-2",
            email: "grace@example.com",
            display_name: null,
          }}
        />
      );

      const avatarEmail = screen.getByTestId("profile-avatar");
      await waitFor(() => {
        expect(avatarEmail.textContent).toBe("GR");
      });
    });

    it("saving trims and calls the API once", async () => {
      const onSaveMock = vi.fn().mockResolvedValue(undefined);
      render(<ProfileForm initialDisplayName="" onSave={onSaveMock} />);

      const input = screen.getByTestId("profile-name-input");
      fireEvent.change(input, { target: { value: "   Grace Hopper   " } });

      const saveBtn = screen.getByTestId("profile-save-btn");
      fireEvent.click(saveBtn);

      await waitFor(() => {
        expect(onSaveMock).toHaveBeenCalledTimes(1);
        expect(onSaveMock).toHaveBeenCalledWith(
          "Grace Hopper",
          expect.objectContaining({ display_name: "Grace Hopper" })
        );
      });
    });

    it("a name over 60 characters shows its error without calling the API", async () => {
      const onSaveMock = vi.fn();
      render(<ProfileForm initialDisplayName="" onSave={onSaveMock} />);

      const input = screen.getByTestId("profile-name-input");
      const longName = "a".repeat(61);
      fireEvent.change(input, { target: { value: longName } });

      const saveBtn = screen.getByTestId("profile-save-btn");
      fireEvent.click(saveBtn);

      expect(onSaveMock).not.toHaveBeenCalled();
      const errorMsg = await screen.findByTestId("profile-form-error");
      expect(errorMsg.textContent).toBe(
        "Display name must be 60 characters or fewer."
      );
    });

    it("the menu opens, closes on Escape, and returns focus", async () => {
      render(
        <ProfileMenu
          user={{
            id: "user-1",
            email: "test@example.com",
            display_name: "Test User",
          }}
        />
      );

      const avatar = screen.getByTestId("profile-avatar");
      expect(screen.queryByRole("menu")).toBeNull();

      // Open menu
      fireEvent.click(avatar);
      const menu = await screen.findByRole("menu");
      expect(menu).toBeDefined();
      expect(screen.getByTestId("menu-item-edit-profile")).toBeDefined();
      expect(screen.getByTestId("menu-item-change-password")).toBeDefined();
      expect(screen.getByTestId("menu-item-sign-out")).toBeDefined();

      // Press Escape to close
      fireEvent.keyDown(menu, { key: "Escape" });
      expect(screen.queryByRole("menu")).toBeNull();
      expect(document.activeElement).toBe(avatar);
    });

    it("mismatched new passwords show their error without calling the API", async () => {
      render(<ChangePasswordForm />);

      fireEvent.change(screen.getByTestId("current-password-input"), {
        target: { value: "oldpassword123" },
      });
      fireEvent.change(screen.getByTestId("new-password-input"), {
        target: { value: "newpassword456" },
      });
      fireEvent.change(screen.getByTestId("confirm-password-input"), {
        target: { value: "mismatchpassword" },
      });

      fireEvent.click(screen.getByTestId("change-password-submit-btn"));

      expect(changePassword).not.toHaveBeenCalled();
      const errorMsg = await screen.findByTestId("confirm-password-error");
      expect(errorMsg.textContent).toBe("Passwords do not match.");
    });

    it("a 401 shows “Current password is incorrect.”", async () => {
      vi.mocked(changePassword).mockRejectedValueOnce(
        new ApiError(401, "Current password is incorrect.")
      );

      render(<ChangePasswordForm />);

      fireEvent.change(screen.getByTestId("current-password-input"), {
        target: { value: "wrongpwd123" },
      });
      fireEvent.change(screen.getByTestId("new-password-input"), {
        target: { value: "newpassword456" },
      });
      fireEvent.change(screen.getByTestId("confirm-password-input"), {
        target: { value: "newpassword456" },
      });

      fireEvent.click(screen.getByTestId("change-password-submit-btn"));

      const errorMsg = await screen.findByTestId("current-password-error");
      expect(errorMsg.textContent).toBe("Current password is incorrect.");
    });

    it("success shows “Password changed. Other devices have been signed out.”", async () => {
      vi.mocked(changePassword).mockResolvedValueOnce({ status: "ok" });

      render(<ChangePasswordForm />);

      fireEvent.change(screen.getByTestId("current-password-input"), {
        target: { value: "correctpwd123" },
      });
      fireEvent.change(screen.getByTestId("new-password-input"), {
        target: { value: "newpassword456" },
      });
      fireEvent.change(screen.getByTestId("confirm-password-input"), {
        target: { value: "newpassword456" },
      });

      fireEvent.click(screen.getByTestId("change-password-submit-btn"));

      const successMsg = await screen.findByTestId("change-password-success");
      expect(successMsg.textContent).toBe(
        "Password changed. Other devices have been signed out."
      );
    });
  });

  describe("CredibilityCard", () => {
    it("renders nothing when docHash is not provided (empty state)", () => {
      const { container } = render(<CredibilityCard docHash={null} />);
      expect(container.firstChild).toBeNull();
    });

    it("renders processing state while analysis is running", async () => {
      vi.mocked(getDocumentCredibility).mockResolvedValueOnce({
        status: "processing",
        external_check: "skipped",
        score: 0,
        badge_label: "Analyzing signals...",
        badge_variant: "neutral",
        signals: {
          venue_points: 0,
          citation_points: 0,
          reference_points: 0,
          affiliation_points: 0,
          structure_points: 0,
          bonus_points: 0,
          estimated_references: 0,
          recorded_citations: 0,
          has_doi: false,
          has_academic_affiliation: false,
          structure_sections_found: 0,
          open_artifacts_detected: false,
        },
        disclaimer: "Reporting signals score.",
      });

      render(<CredibilityCard docHash="test-doc-hash" />);

      expect(
        screen.getByTestId("credibility-card-processing")
      ).toBeDefined();
      expect(
        screen.getByText("Analyzing publication signals...")
      ).toBeDefined();
    });

    it("renders reporting evidence without a numeric credibility score", async () => {
      const completedData: CredibilityResponse = {
        status: "completed",
        external_check: "matched",
        score: 82,
        badge_label: "Venue Matched in Crossref",
        badge_variant: "success",
        signals: {
          venue_points: 35,
          citation_points: 20,
          reference_points: 10,
          affiliation_points: 10,
          structure_points: 7,
          bonus_points: 5,
          matched_venue: "CVPR",
          estimated_references: 15,
          recorded_citations: 25,
          publication_year: 2021,
          has_doi: true,
          doi: "10.1109/cvpr.2021.12345",
          has_academic_affiliation: true,
          structure_sections_found: 3,
          open_artifacts_detected: true,
        },
        disclaimer:
          "Reporting signals score. Does not verify experimental correctness or research quality.",
      };

      vi.mocked(getDocumentCredibility).mockResolvedValueOnce(completedData);

      render(<CredibilityCard docHash="test-doc-hash" />);

      await waitFor(() => {
        expect(screen.getByTestId("credibility-card")).toBeDefined();
      });

      // Badge
      const badge = screen.getByTestId("credibility-badge");
      expect(badge.textContent).toBe("Legacy results — upload again to refresh");

      // 5-Row checklist items
      expect(screen.getByText("CVPR")).toBeDefined();
      expect(screen.getByText("Approximately 15")).toBeDefined();
      expect(screen.getByText("Citation data not verified")).toBeDefined();
      expect(screen.getByText("Academic affiliation pattern")).toBeDefined();
      expect(screen.getByText("3 of 4")).toBeDefined();

      // Tooltip for references < 20
      expect(screen.getByTestId("ref-estimate-tooltip")).toBeDefined();

      // Bonus row
      expect(screen.getByTestId("credibility-bonus")).toBeDefined();
      expect(
        screen.getByText("Public code/data link detected; availability not checked.")
      ).toBeDefined();

      // Secondary figure
      expect(screen.queryByTestId("credibility-score-figure")).toBeNull();
    });

    it("renders 'Analysis unavailable' when polling times out (> 180s)", async () => {
      vi.useFakeTimers();

      vi.mocked(getDocumentCredibility).mockResolvedValue({
        status: "processing",
        external_check: "skipped",
        score: 0,
        badge_label: "Analyzing signals...",
        badge_variant: "neutral",
        signals: {
          venue_points: 0,
          citation_points: 0,
          reference_points: 0,
          affiliation_points: 0,
          structure_points: 0,
          bonus_points: 0,
          estimated_references: 0,
          recorded_citations: 0,
          has_doi: false,
          has_academic_affiliation: false,
          structure_sections_found: 0,
          open_artifacts_detected: false,
        },
        disclaimer: "Reporting signals score.",
      });

      render(<CredibilityCard docHash="test-doc-hash" />);

      // Fast-forward past 180 seconds
      await act(async () => {
        await vi.advanceTimersByTimeAsync(181000);
      });

      expect(screen.getByTestId("credibility-card-error")).toBeDefined();
      expect(screen.getByText("Analysis unavailable")).toBeDefined();

      vi.useRealTimers();
    });

    it("renders reference count ('Approximately 14') and section count ('3 of 4') completely without clipping", async () => {
      const formattingData: CredibilityResponse = {
        status: "completed",
        external_check: "matched",
        score: 75,
        badge_label: "Venue Matched in Crossref",
        badge_variant: "success",
        signals: {
          venue_points: 35,
          citation_points: 15,
          reference_points: 10,
          affiliation_points: 10,
          structure_points: 7,
          bonus_points: 0,
          matched_venue: "IEEE Trans. Big Data",
          estimated_references: 14,
          recorded_citations: 12,
          publication_year: 2022,
          has_doi: true,
          doi: "10.1109/TBD.2022.12345",
          has_academic_affiliation: true,
          structure_sections_found: 3,
          open_artifacts_detected: false,
        },
        disclaimer: "Reporting signals score.",
      };

      vi.mocked(getDocumentCredibility).mockResolvedValueOnce(formattingData);

      render(<CredibilityCard docHash="test-format-doc" />);

      await waitFor(() => {
        expect(screen.getByTestId("credibility-card")).toBeDefined();
      });

      const refCountEl = screen.getByTestId("ref-count-text");
      expect(refCountEl.textContent).toBe("Approximately 14");
      expect(refCountEl.className).toContain("shrink-0");

      const sectionCountEl = screen.getByTestId("section-count-text");
      expect(sectionCountEl.textContent).toBe("3 of 4");
      expect(sectionCountEl.className).toContain("shrink-0");
    });

    it("renders 'Approximately 0' and '0 of 4' without blank clipping when counts are 0 or undefined", async () => {
      const zeroData: CredibilityResponse = {
        status: "completed",
        external_check: "not_matched",
        score: 42,
        badge_label: "Unindexed Draft",
        badge_variant: "neutral",
        signals: {
          reference_count_estimated: 0,
          citation_count: 0,
          author_academic_affiliation: false,
          structure_sections_found: 0,
        },
        disclaimer: "Reporting signals score.",
      };

      vi.mocked(getDocumentCredibility).mockResolvedValueOnce(zeroData);

      render(<CredibilityCard docHash="test-zero-doc" />);

      await waitFor(() => {
        expect(screen.getByTestId("credibility-card")).toBeDefined();
      });

      const badge = screen.getByTestId("credibility-badge");
      expect(badge.textContent).toBe("Legacy results — upload again to refresh");

      const refCountEl = screen.getByTestId("ref-count-text");
      expect(refCountEl.textContent).toBe("Approximately 0");

      const sectionCountEl = screen.getByTestId("section-count-text");
      expect(sectionCountEl.textContent).toBe("0 of 4");
    });

    it("renders 'Indexed in OpenAlex' badge when score >= 75", async () => {
      const openAlexData: CredibilityResponse = {
        status: "completed",
        external_check: "matched",
        score: 85,
        badge_label: "Indexed in OpenAlex",
        badge_variant: "success",
        signals: {
          reference_count_estimated: 25,
          citation_count: 50,
          author_academic_affiliation: true,
          structure_sections_found: 4,
          matched_venue: "IEEE Transactions on Pattern Analysis and Machine Intelligence",
          venue_points: 35,
          citation_points: 25,
          reference_points: 20,
          affiliation_points: 10,
          structure_points: 10,
        },
        disclaimer: "Reporting signals score.",
      };

      vi.mocked(getDocumentCredibility).mockResolvedValueOnce(openAlexData);

      render(<CredibilityCard docHash="test-openalex-doc" />);

      await waitFor(() => {
        expect(screen.getByTestId("credibility-card")).toBeDefined();
      });

      const badge = screen.getByTestId("credibility-badge");
      expect(badge.textContent).toBe("Legacy results — upload again to refresh");
      expect(badge.className).toContain("text-emerald-700");
    });
  });

  describe("HelpButton and HelpPanel", () => {
    function HelpTestWrapper() {
      const [isOpen, setIsOpen] = React.useState(false);
      const btnRef = React.useRef<HTMLButtonElement | null>(null);

      return (
        <div>
          <HelpButton
            ref={btnRef}
            isOpen={isOpen}
            onClick={() => setIsOpen((prev) => !prev)}
          />
          <HelpPanel
            isOpen={isOpen}
            onClose={() => setIsOpen(false)}
            triggerRef={btnRef}
          />
        </div>
      );
    }

    it("renders HelpButton with accessible name 'Help' and dynamic aria-expanded", () => {
      render(<HelpTestWrapper />);
      const btn = screen.getByRole("button", { name: "Help" });
      expect(btn).toBeDefined();
      expect(btn.getAttribute("aria-expanded")).toBe("false");

      fireEvent.click(btn);
      expect(btn.getAttribute("aria-expanded")).toBe("true");

      const closeBtn = screen.getByTestId("help-panel-close-btn");
      fireEvent.click(closeBtn);
      expect(btn.getAttribute("aria-expanded")).toBe("false");
    });

    it("renders HelpPanel with accessible dialog semantics, aria-modal='true', and title 'How to use this'", () => {
      render(<HelpTestWrapper />);
      const helpBtn = screen.getByRole("button", { name: "Help" });
      fireEvent.click(helpBtn);

      const dialog = screen.getByRole("dialog");
      expect(dialog).toBeDefined();
      expect(dialog.getAttribute("aria-modal")).toBe("true");
      expect(dialog.getAttribute("aria-labelledby")).toBe("help-panel-title");

      const title = screen.getByRole("heading", { name: "How to use this" });
      expect(title).toBeDefined();
      expect(title.id).toBe("help-panel-title");
    });

    it("renders all seven section headings in exact sequence", () => {
      render(<HelpTestWrapper />);
      fireEvent.click(screen.getByRole("button", { name: "Help" }));

      const expectedHeadings = [
        "Add papers",
        "Control the workspace",
        "Read and verify",
        "Ask questions",
        "Exporting",
        "Session and privacy",
        "Limits",
      ];

      const headings = screen
        .getAllByRole("heading")
        .filter((h) => h.id !== "help-panel-title")
        .map((h) => h.textContent?.trim());

      expect(headings).toEqual(expectedHeadings);
    });

    it("explains multi-paper scope, export, and session limits", () => {
      render(<HelpTestWrapper />);
      fireEvent.click(screen.getByRole("button", { name: "Help" }));

      const dialog = screen.getByRole("dialog");
      const dialogText = dialog.textContent || "";

      expect(dialogText).toContain("20 MB");
      expect(dialogText).toContain("2000 characters");
      expect(dialogText).toContain("Check papers to include them in chat and export");
      expect(dialogText).toContain("Reader mode");
      expect(dialogText).toContain("Author mode");
      expect(dialogText).toContain("may be lost when you refresh or close the page");
    });

    it("closes on Escape key press and restores focus to Help button", async () => {
      render(<HelpTestWrapper />);
      const helpBtn = screen.getByRole("button", { name: "Help" });
      helpBtn.focus();
      expect(document.activeElement).toBe(helpBtn);

      fireEvent.click(helpBtn);
      expect(screen.getByRole("dialog")).toBeDefined();

      fireEvent.keyDown(window, { key: "Escape", code: "Escape" });

      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      expect(document.activeElement).toBe(helpBtn);
    });

    it("closes on backdrop click and restores focus to Help button", async () => {
      render(<HelpTestWrapper />);
      const helpBtn = screen.getByRole("button", { name: "Help" });
      helpBtn.focus();

      fireEvent.click(helpBtn);
      expect(screen.getByRole("dialog")).toBeDefined();

      const backdrop = screen.getByTestId("help-panel-backdrop");
      fireEvent.click(backdrop);

      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      expect(document.activeElement).toBe(helpBtn);
    });

    it("traps focus with Tab and Shift+Tab while open", () => {
      render(<HelpTestWrapper />);
      const helpBtn = screen.getByRole("button", { name: "Help" });
      fireEvent.click(helpBtn);

      const dialog = screen.getByRole("dialog");
      const closeBtn = screen.getByTestId("help-panel-close-btn");

      // With only closeBtn focusable in this dialog, Tab wraps to closeBtn
      closeBtn.focus();
      expect(document.activeElement).toBe(closeBtn);

      fireEvent.keyDown(dialog, { key: "Tab" });
      expect(document.activeElement).toBe(closeBtn);

      fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
      expect(document.activeElement).toBe(closeBtn);
    });

    it("uses pure responsive Tailwind classes for bottom sheet and desktop drawer", () => {
      render(<HelpTestWrapper />);
      fireEvent.click(screen.getByRole("button", { name: "Help" }));

      const dialog = screen.getByRole("dialog");
      const className = dialog.className;

      // Bottom sheet classes for mobile
      expect(className).toContain("bottom-0");
      expect(className).toContain("inset-x-0");
      expect(className).toContain("rounded-t-2xl");

      // Desktop drawer classes for lg:
      expect(className).toContain("lg:inset-y-0");
      expect(className).toContain("lg:right-0");
      expect(className).toContain("lg:w-[440px]");
      expect(className).toContain("lg:rounded-none");
    });
  });

  describe("PdfViewerDrawer and ViewPdfButton", () => {
    function PdfViewerHarness({ initialBlob = "blob:http://localhost:3000/sample-paper-uuid" }: { initialBlob?: string | null }) {
      const [isOpen, setIsOpen] = React.useState(false);
      const [blobUrl] = React.useState<string | null>(initialBlob);
      const btnRef = React.useRef<HTMLButtonElement | null>(null);

      return (
        <div>
          <ViewPdfButton
            ref={btnRef}
            hasDocument={Boolean(blobUrl)}
            isOpen={isOpen}
            onClick={() => setIsOpen((prev) => !prev)}
          />
          <PdfViewerDrawer
            isOpen={isOpen}
            onClose={() => setIsOpen(false)}
            blobUrl={blobUrl}
            filename="sample-paper.pdf"
            triggerRef={btnRef}
          />
        </div>
      );
    }

    it("ViewPdfButton is hidden with no paper and visible with a paper", () => {
      // 1. With no paper loaded: button is not rendered
      const { unmount } = render(
        <ViewPdfButton hasDocument={false} onClick={vi.fn()} />
      );
      expect(screen.queryByRole("button", { name: "View PDF" })).toBeNull();
      expect(screen.queryByTestId("view-pdf-button")).toBeNull();
      unmount();

      // 2. With paper loaded: button is rendered with accessible name and tooltip
      render(<ViewPdfButton hasDocument={true} onClick={vi.fn()} />);
      const btn = screen.getByRole("button", { name: "View PDF" });
      expect(btn).toBeDefined();
      expect(btn.getAttribute("title")).toBe("View PDF");
      expect(btn.getAttribute("aria-label")).toBe("View PDF");
    });

    it("The drawer has role=\"dialog\", aria-modal=\"true\", and the correct aria-label", () => {
      render(
        <PdfViewerDrawer
          isOpen={true}
          onClose={vi.fn()}
          blobUrl="blob:http://localhost:3000/test.pdf"
          filename="test.pdf"
        />
      );

      const dialog = screen.getByRole("dialog");
      expect(dialog).toBeDefined();
      expect(dialog.getAttribute("aria-modal")).toBe("true");
      expect(dialog.getAttribute("aria-label")).toBe("Original PDF Document");
    });

    it("opens the embedded PDF at a requested page", () => {
      render(
        <PdfViewerDrawer
          isOpen={true}
          onClose={vi.fn()}
          blobUrl="blob:http://localhost:3000/test.pdf"
          filename="test.pdf"
          pageNumber={7}
        />
      );

      const preview = screen.getByLabelText("PDF Document Preview");
      expect(preview.getAttribute("data")).toBe(
        "blob:http://localhost:3000/test.pdf#page=7"
      );
    });

    it("Escape, the close button, and a backdrop click each close the drawer", async () => {
      // 1. Close button
      const onCloseBtn = vi.fn();
      const { unmount: unmount1 } = render(
        <PdfViewerDrawer
          isOpen={true}
          onClose={onCloseBtn}
          blobUrl="blob:http://localhost:3000/test.pdf"
        />
      );
      fireEvent.click(screen.getByTestId("pdf-viewer-close-btn"));
      expect(onCloseBtn).toHaveBeenCalledTimes(1);
      unmount1();

      // 2. Backdrop click
      const onCloseBackdrop = vi.fn();
      const { unmount: unmount2 } = render(
        <PdfViewerDrawer
          isOpen={true}
          onClose={onCloseBackdrop}
          blobUrl="blob:http://localhost:3000/test.pdf"
        />
      );
      fireEvent.click(screen.getByTestId("pdf-viewer-backdrop"));
      expect(onCloseBackdrop).toHaveBeenCalledTimes(1);
      unmount2();

      // 3. Escape key
      const onCloseEscape = vi.fn();
      render(
        <PdfViewerDrawer
          isOpen={true}
          onClose={onCloseEscape}
          blobUrl="blob:http://localhost:3000/test.pdf"
        />
      );
      fireEvent.keyDown(window, { key: "Escape", code: "Escape" });
      expect(onCloseEscape).toHaveBeenCalledTimes(1);
    });

    it("Focus returns to the View PDF button on close", async () => {
      render(<PdfViewerHarness />);

      const viewBtn = screen.getByRole("button", { name: "View PDF" });
      viewBtn.focus();
      expect(document.activeElement).toBe(viewBtn);

      // Open drawer
      fireEvent.click(viewBtn);
      expect(screen.getByRole("dialog")).toBeDefined();

      // Close drawer via close button
      const closeBtn = screen.getByTestId("pdf-viewer-close-btn");
      fireEvent.click(closeBtn);

      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      expect(document.activeElement).toBe(viewBtn);
    });

    it("Mount, unmount, and remount keeps a valid URL and doesn’t show a revoked blob", () => {
      const revokeSpy = vi.spyOn(URL, "revokeObjectURL");
      const testBlobUrl = "blob:http://localhost:3000/react-strict-mode-blob-uuid";

      // Initial Mount
      const { unmount } = render(
        <PdfViewerDrawer
          isOpen={true}
          onClose={vi.fn()}
          blobUrl={testBlobUrl}
        />
      );

      // Unmount (as happens under React Strict Mode or drawer toggle)
      unmount();

      // URL must NOT be revoked on simple unmount
      expect(revokeSpy).not.toHaveBeenCalled();

      // Remount
      render(
        <PdfViewerDrawer
          isOpen={true}
          onClose={vi.fn()}
          blobUrl={testBlobUrl}
        />
      );

      const objectEl = screen.getByRole("dialog").querySelector("object");
      expect(objectEl).toBeDefined();
      expect(objectEl?.getAttribute("data")).toBe(testBlobUrl);
      expect(revokeSpy).not.toHaveBeenCalled();

      revokeSpy.mockRestore();
    });

    it("The fallback text and “Open in new tab” link are present in the DOM", () => {
      const testBlobUrl = "blob:http://localhost:3000/document-fallback.pdf";
      render(
        <PdfViewerDrawer
          isOpen={true}
          onClose={vi.fn()}
          blobUrl={testBlobUrl}
        />
      );

      // Fallback text
      expect(
        screen.getByText("Your browser can’t show this PDF inline.")
      ).toBeDefined();

      // "Open in new tab" link inside the fallback
      const link = screen.getByRole("link", { name: /open in new tab/i });
      expect(link).toBeDefined();
      expect(link.getAttribute("href")).toBe(testBlobUrl);
      expect(link.getAttribute("target")).toBe("_blank");

      // Privacy statement
      expect(
        screen.getByText(
          "Your original PDF is stored privately and loaded through your signed-in account."
        )
      ).toBeDefined();
    });
  });
});
