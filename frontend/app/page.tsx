"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, MessageSquare, Sparkles } from "lucide-react";
import { AuthPanel } from "@/components/AuthPanel";
import { ProfileMenu } from "@/components/ProfileMenu";
import { SourcePanel } from "@/components/SourcePanel";
import { StudioPanel } from "@/components/StudioPanel";
import { ChatPanel, MessageWithSources, DocumentStatus } from "@/components/ChatPanel";
import { ExportButton } from "@/components/ExportButton";
import { ViewPdfButton } from "@/components/ViewPdfButton";
import { PdfViewerDrawer } from "@/components/PdfViewerDrawer";
import { HistoryButton } from "@/components/HistoryButton";
import { HelpButton } from "@/components/HelpButton";
import { HelpPanel } from "@/components/HelpPanel";
import {
  ApiError,
  ExportMessage,
  SummaryResponse,
  UploadResponse,
  UserResponse,
  WorkspaceResponse,
  WorkspaceWrite,
  createWorkspace,
  getMe,
  getProfile,
  getSummary,
  listDocuments,
  updateWorkspace,
} from "@/lib/api";

type MobileTab = "source" | "chat" | "studio";

interface TabItem {
  id: MobileTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const MOBILE_TABS: readonly TabItem[] = [
  { id: "source", label: "Source", icon: BookOpen },
  { id: "chat", label: "Chat", icon: MessageSquare },
  { id: "studio", label: "Summary", icon: Sparkles },
] as const;

export default function Home() {
  const [currentUser, setCurrentUser] = useState<UserResponse | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState(true);

  const [uploadResult, setUploadResult] = useState<UploadResponse | null>(null);
  const [documents, setDocuments] = useState<UploadResponse[]>([]);
  const [selectedDocHashes, setSelectedDocHashes] = useState<string[]>([]);
  const [summariesByDoc, setSummariesByDoc] = useState<
    Record<string, SummaryResponse>
  >({});
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [isSummaryLoading, setIsSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [isIndexing, setIsIndexing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeUploadHashRef = useRef("");
  const summaryAbortControllerRef = useRef<AbortController | null>(null);
  const workspaceIdRef = useRef<string | null>(null);
  const workspaceSaveRef = useRef<Promise<unknown> | null>(null);
  const workspaceAutosaveSuppressedRef = useRef(false);
  const [personaMode, setPersonaMode] = useState<"reader" | "author">("reader");

  const documentStatus: DocumentStatus = isIndexing
    ? "indexing"
    : uploadResult?.doc_hash
    ? "ready"
    : "none";

  const handleTriggerUpload = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    } else {
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement | null;
      input?.click();
    }
  };

  const handleAddPaper = () => {
    if (documents.length < 5) handleTriggerUpload();
  };

  // Lift chat messages state keyed by active document ID for the session (in-memory React state)
  const [chatMessagesByDoc, setChatMessagesByDoc] = useState<
    Record<string, MessageWithSources[]>
  >({});

  const activeDocHash = uploadResult?.doc_hash ?? "";
  const chatScope = selectedDocHashes.length
    ? selectedDocHashes
    : activeDocHash
      ? [activeDocHash]
      : [];
  const chatScopeKey = chatScope.slice().sort().join(":");
  const currentChatMessages = useMemo(
    () => (chatScopeKey ? chatMessagesByDoc[chatScopeKey] ?? [] : []),
    [chatScopeKey, chatMessagesByDoc]
  );

  const handleChatMessagesChange = (
    updater:
      | MessageWithSources[]
      | ((prev: MessageWithSources[]) => MessageWithSources[])
  ) => {
    if (!chatScopeKey) return;
    setChatMessagesByDoc((prev) => {
      const prevMessages = prev[chatScopeKey] ?? [];
      const nextMessages =
        typeof updater === "function" ? updater(prevMessages) : updater;
      return {
        ...prev,
        [chatScopeKey]: nextMessages,
      };
    });
  };

  const workspacePayload = useCallback((): WorkspaceWrite | null => {
    const scopeHashes = chatScopeKey ? chatScopeKey.split(":") : [];
    if (!documents.length || !scopeHashes.length || !activeDocHash) return null;
    return {
      document_hashes: documents.map((document) => document.doc_hash),
      selected_document_hashes: scopeHashes,
      active_document_hash: activeDocHash,
      persona: personaMode,
      messages: currentChatMessages.slice(-200).map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        sources: message.sources ?? [],
        verification: message.verification,
        scope_document_hashes: message.scopeDocumentHashes ?? scopeHashes,
      })),
    };
  }, [documents, chatScopeKey, activeDocHash, personaMode, currentChatMessages]);

  const flushWorkspace = useCallback(async () => {
    if (workspaceAutosaveSuppressedRef.current) return;
    const payload = workspacePayload();
    if (!payload) return;
    await workspaceSaveRef.current?.catch(() => undefined);
    const pending = workspaceIdRef.current
      ? updateWorkspace(workspaceIdRef.current, payload)
      : createWorkspace(payload).then((workspace) => {
          workspaceIdRef.current = workspace.id;
          return workspace;
        });
    workspaceSaveRef.current = pending;
    await pending;
  }, [workspacePayload]);

  useEffect(() => {
    if (!currentUser || !chatScope.length) return;
    const timer = window.setTimeout(() => void flushWorkspace().catch(() => undefined), 800);
    return () => window.clearTimeout(timer);
  }, [currentUser, chatScope.length, flushWorkspace]);

  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const helpButtonRef = useRef<HTMLButtonElement | null>(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [isPdfViewerOpen, setIsPdfViewerOpen] = useState(false);
  const [pdfPageNumber, setPdfPageNumber] = useState<number | null>(null);
  const currentBlobUrlRef = useRef<string | null>(null);
  const blobUrlsByDocRef = useRef<Record<string, string>>({});
  const viewPdfButtonRef = useRef<HTMLButtonElement | null>(null);

  // Desktop summary panel adjustable width (default 380px, min 280px, max 700px)
  const [summaryWidth, setSummaryWidth] = useState(380);
  const isResizingRef = useRef(false);

  const startResizing = (mouseDownEvent: React.MouseEvent) => {
    mouseDownEvent.preventDefault();
    isResizingRef.current = true;
    const startX = mouseDownEvent.clientX;
    const startWidth = summaryWidth;

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!isResizingRef.current) return;
      const delta = startX - moveEvent.clientX;
      const newWidth = Math.min(Math.max(startWidth + delta, 280), 700);
      setSummaryWidth(newWidth);
    };

    const onMouseUp = () => {
      isResizingRef.current = false;
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  // Mobile navigation state: default to 'chat' consistently on server and client
  const [activeTab, setActiveTab] = useState<MobileTab>("chat");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    let isMounted = true;
    async function checkSession() {
      try {
        const user = await getMe();
        let fullUser: UserResponse = user;
        try {
          const profile = await getProfile();
          if (profile && profile.id) {
            fullUser = profile;
          }
        } catch {
          // Fall back to getMe user
        }
        if (isMounted) {
          setCurrentUser(fullUser);
        }
      } catch {
        if (isMounted) {
          setCurrentUser(null);
        }
      } finally {
        if (isMounted) {
          setIsCheckingSession(false);
        }
      }
    }

    checkSession();

    return () => {
      isMounted = false;
    };
  }, []);

  // Hydration & memory rule: capture file selection in onChange/drop, store blob URL in state,
  // and revoke previous blob URL safely when a new file is uploaded or session resets.
  useEffect(() => {
    const handleFileChange = (e: Event) => {
      const target = e.target as HTMLInputElement | null;
      if (target && target.type === "file" && target.files && target.files.length > 0) {
        const file = target.files[0];
        if (file && file.type === "application/pdf") {
          const url = URL.createObjectURL(file);
          currentBlobUrlRef.current = url;
          setPdfBlobUrl(url);
        }
      }
    };

    const handleFileDrop = (e: DragEvent) => {
      const files = e.dataTransfer?.files;
      if (files && files.length > 0 && files[0].type === "application/pdf") {
        const url = URL.createObjectURL(files[0]);
        currentBlobUrlRef.current = url;
        setPdfBlobUrl(url);
      }
    };

    document.addEventListener("change", handleFileChange, true);
    document.addEventListener("drop", handleFileDrop, true);
    return () => {
      document.removeEventListener("change", handleFileChange, true);
      document.removeEventListener("drop", handleFileDrop, true);
    };
  }, []);

  const handleUploaded = async (result: UploadResponse) => {
    if (workspaceAutosaveSuppressedRef.current) {
      workspaceIdRef.current = null;
      workspaceAutosaveSuppressedRef.current = false;
    }
    summaryAbortControllerRef.current?.abort();
    const summaryController = new AbortController();
    summaryAbortControllerRef.current = summaryController;
    activeUploadHashRef.current = result.doc_hash;
    setIsIndexing(false);
    setDocuments((prev) => {
      const existing = prev.find((document) => document.doc_hash === result.doc_hash);
      return existing ? prev : [...prev, result].slice(0, 5);
    });
    if (currentBlobUrlRef.current) {
      blobUrlsByDocRef.current[result.doc_hash] = currentBlobUrlRef.current;
    }
    setSelectedDocHashes((prev) =>
      prev.length ? prev : [result.doc_hash]
    );
    setSummary(null);
    setUploadResult(result);
    setIsSummaryLoading(true);
    setSummaryError(null);
    setActiveTab("chat"); // Chat is the default tab after upload on mobile

    try {
      const summaryData = await getSummary(
        result.doc_hash,
        summaryController.signal
      );
      setSummariesByDoc((prev) => ({ ...prev, [result.doc_hash]: summaryData }));
      if (activeUploadHashRef.current === result.doc_hash) setSummary(summaryData);
    } catch (err) {
      if (summaryController.signal.aborted) return;
      if (activeUploadHashRef.current === result.doc_hash) {
        if (err instanceof ApiError) {
          setSummaryError(err.detail);
        } else if (err instanceof Error) {
          setSummaryError(err.message);
        } else {
          setSummaryError("An unexpected error occurred while loading summary.");
        }
      }
    } finally {
      if (activeUploadHashRef.current === result.doc_hash) {
        setIsSummaryLoading(false);
        summaryAbortControllerRef.current = null;
      }
    }
  };

  const handleReset = () => {
    activeUploadHashRef.current = "";
    summaryAbortControllerRef.current?.abort();
    summaryAbortControllerRef.current = null;
    setIsIndexing(false);
    Object.values(blobUrlsByDocRef.current).forEach((url) => URL.revokeObjectURL(url));
    blobUrlsByDocRef.current = {};
    currentBlobUrlRef.current = null;
    setPdfBlobUrl(null);
    setIsPdfViewerOpen(false);
    setUploadResult(null);
    setDocuments([]);
    setSelectedDocHashes([]);
    setSummariesByDoc({});
    setSummary(null);
    setSummaryError(null);
    setIsSummaryLoading(false);
    setActiveTab("chat");
    setChatMessagesByDoc({});
    workspaceIdRef.current = null;
    workspaceAutosaveSuppressedRef.current = false;
    setPersonaMode("reader");
  };

  const handleRestoreWorkspace = async (workspace: WorkspaceResponse) => {
    const library = await listDocuments();
    const restoredDocuments = library.filter((document) =>
      workspace.document_hashes.includes(document.doc_hash)
    );
    const activeDocument =
      restoredDocuments.find(
        (document) => document.doc_hash === workspace.active_document_hash
      ) ?? restoredDocuments[0];
    if (!activeDocument) {
      throw new Error("The papers in this workspace are no longer available.");
    }
    const key = workspace.selected_document_hashes.slice().sort().join(":");
    setDocuments(restoredDocuments);
    setSelectedDocHashes(workspace.selected_document_hashes);
    setUploadResult(activeDocument);
    activeUploadHashRef.current = activeDocument.doc_hash;
    setChatMessagesByDoc({
      [key]: workspace.messages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        sources: message.sources,
        verification: message.verification ?? undefined,
        scopeDocumentHashes: message.scope_document_hashes,
      })),
    });
    setPersonaMode(workspace.persona);
    workspaceIdRef.current = workspace.id;
    workspaceAutosaveSuppressedRef.current = false;
    const restoredSummary = await getSummary(activeDocument.doc_hash);
    setSummary(restoredSummary);
    setSummariesByDoc({ [activeDocument.doc_hash]: restoredSummary });
  };

  const handleSelectDocument = async (docHash: string) => {
    const document = documents.find((item) => item.doc_hash === docHash);
    if (!document) return;
    activeUploadHashRef.current = docHash;
    setUploadResult(document);
    const blobUrl = blobUrlsByDocRef.current[docHash] ?? null;
    currentBlobUrlRef.current = blobUrl;
    setPdfBlobUrl(blobUrl);
    const cachedSummary = summariesByDoc[docHash] ?? null;
    setSummary(cachedSummary);
    setSummaryError(null);
    setIsSummaryLoading(!cachedSummary);
    if (!cachedSummary) {
      try {
        const loadedSummary = await getSummary(docHash);
        setSummariesByDoc((prev) => ({ ...prev, [docHash]: loadedSummary }));
        if (activeUploadHashRef.current === docHash) setSummary(loadedSummary);
      } catch (err) {
        if (activeUploadHashRef.current === docHash) {
          setSummaryError(
            err instanceof Error ? err.message : "Could not load the paper summary."
          );
        }
      } finally {
        if (activeUploadHashRef.current === docHash) setIsSummaryLoading(false);
      }
    }
  };

  const handleOpenSource = (
    docHash: string | null | undefined,
    pageNumber: number
  ) => {
    const target =
      documents.find((document) => document.doc_hash === docHash) ?? uploadResult;
    if (!target) return;
    if (target.doc_hash !== uploadResult?.doc_hash) void handleSelectDocument(target.doc_hash);
    setPdfBlobUrl(blobUrlsByDocRef.current[target.doc_hash] ?? null);
    setPdfPageNumber(pageNumber);
    setIsPdfViewerOpen(true);
  };

  const handleToggleDocument = (docHash: string) => {
    setSelectedDocHashes((prev) => {
      if (prev.includes(docHash)) {
        return prev.length === 1 ? prev : prev.filter((hash) => hash !== docHash);
      }
      return prev.length >= 5 ? prev : [...prev, docHash];
    });
  };

  const handleRemoveDocument = (docHash: string) => {
    const remaining = documents.filter((document) => document.doc_hash !== docHash);
    setDocuments(remaining);
    setSelectedDocHashes((prev) => {
      const selected = prev.filter((hash) => hash !== docHash);
      return selected.length ? selected : remaining[0] ? [remaining[0].doc_hash] : [];
    });
    setSummariesByDoc((prev) => {
      const next = { ...prev };
      delete next[docHash];
      return next;
    });
    const blobUrl = blobUrlsByDocRef.current[docHash];
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    delete blobUrlsByDocRef.current[docHash];

    if (uploadResult?.doc_hash === docHash) {
      summaryAbortControllerRef.current?.abort();
      summaryAbortControllerRef.current = null;
      const nextDocument = remaining[0] ?? null;
      activeUploadHashRef.current = nextDocument?.doc_hash ?? "";
      setUploadResult(nextDocument);
      setSummary(nextDocument ? summariesByDoc[nextDocument.doc_hash] ?? null : null);
      const nextBlobUrl = nextDocument
        ? blobUrlsByDocRef.current[nextDocument.doc_hash] ?? null
        : null;
      currentBlobUrlRef.current = nextBlobUrl;
      setPdfBlobUrl(nextBlobUrl);
    }
  };

  const handleSignOut = () => {
    setCurrentUser(null);
    handleReset();
  };

  const handleAuthSuccess = (user: UserResponse) => {
    setCurrentUser(user);
    handleReset();
  };

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const nextIndex = (index + 1) % MOBILE_TABS.length;
      setActiveTab(MOBILE_TABS[nextIndex].id);
      tabRefs.current[nextIndex]?.focus();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prevIndex = (index - 1 + MOBILE_TABS.length) % MOBILE_TABS.length;
      setActiveTab(MOBILE_TABS[prevIndex].id);
      tabRefs.current[prevIndex]?.focus();
    }
  };

  // 1. Startup screen while checking session
  if (isCheckingSession) {
    return (
      <div
        data-testid="startup-screen"
        className="w-full h-full flex flex-1 flex-col items-center justify-center bg-bg-base text-text-primary p-6 transition-colors"
      >
        <div className="flex flex-col items-center gap-4">
          <div className="flex items-center gap-2 select-none">
            <span className="text-3xl font-bold tracking-tight text-blue-600 dark:text-accent-blue">
              Research
            </span>
            <span className="text-3xl font-medium text-slate-700 dark:text-text-primary">
              Assistant
            </span>
          </div>
          <div className="flex items-center gap-2.5 text-text-secondary text-sm">
            <div className="w-4 h-4 border-2 border-blue-600 dark:border-accent-blue border-t-transparent rounded-full animate-spin" />
            <span>Loading...</span>
          </div>
        </div>
      </div>
    );
  }

  // 2. Unauthenticated: AuthPanel
  if (!currentUser) {
    return (
      <>
        <HelpButton
          ref={helpButtonRef}
          isOpen={isHelpOpen}
          onClick={() => setIsHelpOpen((prev) => !prev)}
        />
        <AuthPanel onSuccess={handleAuthSuccess} />
        <PdfViewerDrawer
        isOpen={isPdfViewerOpen}
        onClose={() => setIsPdfViewerOpen(false)}
        blobUrl={pdfBlobUrl}
        filename={uploadResult?.filename}
        pageNumber={pdfPageNumber}
        triggerRef={viewPdfButtonRef}
      />

      <HelpPanel
          isOpen={isHelpOpen}
          onClose={() => setIsHelpOpen(false)}
          triggerRef={helpButtonRef}
        />
      </>
    );
  }

  // 3. Authenticated: Workspace
  return (
    <div className="w-full h-full flex flex-col flex-1 min-h-0 overflow-hidden bg-bg-base text-text-primary transition-colors duration-150">
      <ProfileMenu
        user={currentUser}
        onUserUpdate={(updated) => setCurrentUser(updated)}
        onSignOut={handleSignOut}
        onBeforeSignOut={flushWorkspace}
      />

      <ExportButton
        docHashes={chatScope.filter((hash) => Boolean(summariesByDoc[hash]))}
        messages={currentChatMessages.slice(-200).map((m) => ({
          role: m.role,
          text: m.content,
          sources: m.sources,
          scope_document_hashes: m.scopeDocumentHashes,
        }))}
      />

      <HistoryButton
        onRestore={handleRestoreWorkspace}
        onDelete={(workspaceId) => {
          if (workspaceIdRef.current === workspaceId) {
            workspaceAutosaveSuppressedRef.current = true;
            workspaceIdRef.current = null;
          }
        }}
      />

      <ViewPdfButton
        ref={viewPdfButtonRef}
        hasDocument={Boolean(uploadResult)}
        isOpen={isPdfViewerOpen}
        onClick={() => setIsPdfViewerOpen((prev) => !prev)}
      />

      <HelpButton
        ref={helpButtonRef}
        isOpen={isHelpOpen}
        onClick={() => setIsHelpOpen((prev) => !prev)}
      />

      {/* Desktop: Three columns (hidden on phone/tablet, flex on lg and above) */}
      <div
        data-testid="desktop-workspace"
        className="hidden lg:flex flex-1 min-h-0 flex-row overflow-hidden w-full h-full"
      >
        {/* Left Panel: Document Info & Upload reset */}
        <aside
          data-testid="desktop-source-panel"
          className="w-[280px] flex-shrink-0 h-full overflow-y-auto border-r border-border-subtle bg-surface-panel transition-colors"
        >
          <SourcePanel
            docHash={uploadResult?.doc_hash}
            filename={uploadResult?.filename}
            pageCount={uploadResult?.page_count}
            chunkCount={uploadResult?.chunk_count}
            onReset={handleReset}
            isReady={Boolean(summary && !isSummaryLoading)}
            onUploaded={handleUploaded}
            fileInputRef={fileInputRef}
            onIndexingStart={() => setIsIndexing(true)}
            onUploadError={() => setIsIndexing(false)}
            documents={documents}
            selectedDocHashes={chatScope}
            onSelectDocument={handleSelectDocument}
            onToggleDocument={handleToggleDocument}
            onAddPaper={handleAddPaper}
            onRemoveDocument={handleRemoveDocument}
          />
        </aside>

        {/* Center Column: Q&A Chat */}
        <section
          data-testid="desktop-chat-panel"
          className="flex-1 min-w-0 h-full overflow-hidden p-3 sm:p-4 bg-bg-base transition-colors"
        >
          <ChatPanel
            docHash={uploadResult?.doc_hash ?? ""}
            docHashes={chatScope}
            documentStatus={documentStatus}
            onUploadClick={handleTriggerUpload}
            fileInputRef={fileInputRef}
            messages={currentChatMessages}
            onMessagesChange={handleChatMessagesChange}
            onOpenSource={handleOpenSource}
            persona={personaMode}
            onPersonaChange={setPersonaMode}
          />
        </section>

        {/* Right Column: Structured Summary */}
        <aside
          data-testid="desktop-studio-panel"
          className="w-[360px] flex-shrink-0 h-full overflow-y-auto border-l border-border-subtle bg-surface-panel transition-colors"
        >
          <StudioPanel
            summary={summary}
            isLoading={isSummaryLoading}
            error={summaryError}
            documents={documents}
            activeDocHash={activeDocHash}
            onSelectDocument={handleSelectDocument}
          />
        </aside>
      </div>

      {/* Mobile & Tablet: Single visible panel with bottom tab bar (flex on phone/tablet, hidden on lg and above) */}
      <div
        data-testid="mobile-workspace"
        className="flex lg:hidden flex-1 min-h-0 flex-col overflow-hidden w-full h-full"
      >
        {/* Active Panel View: keep mounted across tab switches, toggle visibility with hidden */}
        <div className="flex-1 min-h-0 overflow-y-auto w-full">
          <div
            data-testid="mobile-source-container"
            className={`h-full w-full ${activeTab === "source" ? "" : "hidden"}`}
          >
            <SourcePanel
              docHash={uploadResult?.doc_hash}
              filename={uploadResult?.filename}
              pageCount={uploadResult?.page_count}
              chunkCount={uploadResult?.chunk_count}
              onReset={handleReset}
              isReady={Boolean(summary && !isSummaryLoading)}
              onUploaded={handleUploaded}
              fileInputRef={fileInputRef}
              onIndexingStart={() => setIsIndexing(true)}
              onUploadError={() => setIsIndexing(false)}
              documents={documents}
              selectedDocHashes={chatScope}
              onSelectDocument={handleSelectDocument}
              onToggleDocument={handleToggleDocument}
              onAddPaper={handleAddPaper}
              onRemoveDocument={handleRemoveDocument}
            />
          </div>
          <div
            data-testid="mobile-chat-container"
            className={`h-full w-full p-2.5 sm:p-4 bg-bg-base ${activeTab === "chat" ? "" : "hidden"}`}
          >
            <ChatPanel
              docHash={uploadResult?.doc_hash ?? ""}
              docHashes={chatScope}
              documentStatus={documentStatus}
              onUploadClick={handleTriggerUpload}
              fileInputRef={fileInputRef}
              messages={currentChatMessages}
              onMessagesChange={handleChatMessagesChange}
              onOpenSource={handleOpenSource}
              persona={personaMode}
              onPersonaChange={setPersonaMode}
            />
          </div>
          <div
            data-testid="mobile-studio-container"
            className={`h-full w-full ${activeTab === "studio" ? "" : "hidden"}`}
          >
            <StudioPanel
              summary={summary}
              isLoading={isSummaryLoading}
              error={summaryError}
              documents={documents}
              activeDocHash={activeDocHash}
              onSelectDocument={handleSelectDocument}
            />
          </div>
        </div>

        {/* Mobile/Tablet Bottom Tab Bar */}
        <nav
          role="tablist"
          aria-label="Workspace tabs"
          className="w-full h-16 border-t border-border-subtle bg-surface-panel flex items-center justify-around flex-shrink-0 px-2 pb-[env(safe-area-inset-bottom)] shadow-lg transition-colors lg:hidden"
        >
          {MOBILE_TABS.map((tab, index) => {
            const isSelected = activeTab === tab.id;
            const Icon = tab.icon;

            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                role="tab"
                id={`tab-${tab.id}`}
                aria-selected={isSelected}
                aria-controls={`panel-${tab.id}`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                className={`flex-1 flex flex-col items-center justify-center py-2 px-2 rounded-xl text-xs font-medium transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 min-h-[44px] ${
                  isSelected
                    ? "text-blue-600 dark:text-accent-blue bg-surface-pill shadow-sm"
                    : "text-text-muted hover:text-text-primary hover:bg-surface-pill-hover"
                }`}
              >
                <Icon className="w-4 h-4 mb-1" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <PdfViewerDrawer
        isOpen={isPdfViewerOpen}
        onClose={() => setIsPdfViewerOpen(false)}
        blobUrl={pdfBlobUrl}
        filename={uploadResult?.filename}
        pageNumber={pdfPageNumber}
        triggerRef={viewPdfButtonRef}
      />

      <HelpPanel
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
        triggerRef={helpButtonRef}
      />
    </div>
  );
}
