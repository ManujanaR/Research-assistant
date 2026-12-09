"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Send,
  Mic,
  Square,
  AlertCircle,
  Bot,
  User,
  Loader2,
  ChevronDown,
  ChevronUp,
  Sparkles,
  UploadCloud,
  ShieldCheck,
  ShieldAlert,
} from "lucide-react";
import {
  AnswerVerification,
  ChatMessage,
  ChatSource,
  streamChat,
} from "@/lib/api";
import { SourceCard } from "./SourceCard";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { useVoiceChat } from "@/lib/useVoiceChat";

export interface MessageWithSources extends ChatMessage {
  id: string;
  sources?: ChatSource[];
  verification?: AnswerVerification;
  scopeDocumentHashes?: string[];
}

export type DocumentStatus = "none" | "indexing" | "ready";

export type PersonaMode = "reader" | "author";

export interface SuggestionChip {
  id: string;
  label: string;
  fullText: string;
}

export const PERSONA_CHIPS: Record<PersonaMode, SuggestionChip[]> = {
  reader: [
    {
      id: "reader-core-findings",
      label: "Core Findings",
      fullText: "What are the core findings and main conclusions?",
    },
    {
      id: "reader-methodology",
      label: "Methodology",
      fullText: "Summarize the methodology used in this paper.",
    },
    {
      id: "reader-dataset-setup",
      label: "Dataset / Setup",
      fullText: "What dataset or experimental setup was evaluated?",
    },
  ],
  author: [
    {
      id: "author-flaws-limitations",
      label: "Explicit Limitations & Grounded Critique",
      fullText:
        "Separate explicitly stated limitations from cautious, document-grounded critique.",
    },
    {
      id: "author-gaps-improvements",
      label: "Requirements Gaps & Improvements",
      fullText:
        "What requirements gaps, unaddressed edge cases, and grounded improvements are visible in this document?",
    },
    {
      id: "author-abstract-vs-findings",
      label: "Abstract vs Findings, if an abstract is present",
      fullText:
        "Does the abstract accurately summarize all the main results and findings reported in the paper?",
    },
  ],
};

const MULTI_PAPER_CHIPS: Record<PersonaMode, SuggestionChip[]> = {
  reader: [
    {
      id: "reader-compare-methods",
      label: "Compare Methods",
      fullText: "Compare the methodologies used in the selected papers.",
    },
    {
      id: "reader-agreement",
      label: "Agreement & Conflict",
      fullText: "Where do the selected papers' findings agree or disagree?",
    },
    {
      id: "reader-separate-summaries",
      label: "Separate Summaries",
      fullText: "Summarize each selected paper separately without combining their conclusions.",
    },
  ],
  author: [
    {
      id: "author-compare-evidence",
      label: "Compare Evidence",
      fullText: "Which selected paper provides stronger evidence, and why?",
    },
    {
      id: "author-compare-limitations",
      label: "Compare Limitations",
      fullText: "Compare the explicit limitations and grounded weaknesses across the selected papers.",
    },
    {
      id: "author-relevance",
      label: "Find Relevant Paper",
      fullText: "Identify which selected paper is most relevant to my question and explain why.",
    },
  ],
};

export interface ChatPanelProps {
  docHash: string;
  docHashes?: string[];
  documentStatus?: DocumentStatus;
  onUploadClick?: () => void;
  fileInputRef?: React.RefObject<HTMLInputElement | null>;
  messages?: MessageWithSources[];
  onMessagesChange?: (
    updater:
      | MessageWithSources[]
      | ((prev: MessageWithSources[]) => MessageWithSources[])
  ) => void;
  onOpenSource?: (docHash: string | null | undefined, pageNumber: number) => void;
  onConversationComplete?: (messages: MessageWithSources[]) => void;
  persona?: PersonaMode;
  onPersonaChange?: (persona: PersonaMode) => void;
}

export function ChatPanel({
  docHash,
  docHashes,
  documentStatus: documentStatusProp,
  onUploadClick,
  fileInputRef,
  messages: controlledMessages,
  onMessagesChange,
  onOpenSource,
  onConversationComplete,
  persona: controlledPersona,
  onPersonaChange,
}: ChatPanelProps) {
  const effectiveStatus: DocumentStatus =
    documentStatusProp ?? (docHash ? "ready" : "none");
  const chatScope = docHashes?.length ? docHashes : docHash ? [docHash] : [];
  const isMultiPaperScope = chatScope.length > 1;

  const [internalMessages, setInternalMessages] = useState<MessageWithSources[]>([]);
  const messages =
    controlledMessages !== undefined ? controlledMessages : internalMessages;

  const setMessages = (
    updater:
      | MessageWithSources[]
      | ((prev: MessageWithSources[]) => MessageWithSources[])
  ) => {
    if (onMessagesChange) {
      onMessagesChange(updater);
    } else {
      setInternalMessages(updater);
    }
  };

  const [input, setInput] = useState("");
  const [webSearch, setWebSearch] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Track expanded citation block per message: msgId -> boolean
  const [expandedCitationBlocks, setExpandedCitationBlocks] = useState<
    Record<string, boolean>
  >({});

  const [internalPersonaMode, setInternalPersonaMode] = useState<PersonaMode>("reader");
  const personaMode = controlledPersona ?? internalPersonaMode;
  const setPersonaMode = (persona: PersonaMode) => {
    setInternalPersonaMode(persona);
    onPersonaChange?.(persona);
  };
  const suggestionChips = isMultiPaperScope
    ? MULTI_PAPER_CHIPS[personaMode]
    : PERSONA_CHIPS[personaMode];
  const [isMobileSuggestionsOpen, setIsMobileSuggestionsOpen] = useState(false);

  const formRef = useRef<HTMLFormElement | null>(null);
  const voice = useVoiceChat({
    scopeKey: `${chatScope.join(":")}:${personaMode}`,
    onTranscript: setInput,
    onAutoSend: () => {
      const form = formRef.current;
      if (!form || !form.getClientRects().length) return false;
      form.requestSubmit();
      return true;
    },
  });

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const resize = () => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      textarea.style.height = "auto";
      textarea.style.height = `${textarea.scrollHeight}px`;
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [input]);

  const readerTabRef = useRef<HTMLButtonElement | null>(null);
  const authorTabRef = useRef<HTMLButtonElement | null>(null);

  const handlePersonaKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    current: PersonaMode
  ) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const nextMode: PersonaMode = current === "reader" ? "author" : "reader";
      setPersonaMode(nextMode);
      if (nextMode === "reader") {
        readerTabRef.current?.focus();
      } else {
        authorTabRef.current?.focus();
      }
    }
  };

  const handleSelectChip = (fullText: string) => {
    voice.cancelRecording(false);
    voice.voiceDraftRef.current = false;
    setInput(fullText);
    textareaRef.current?.focus();
  };

  const abortControllerRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortControllerRef.current?.abort(), []);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const prevMessagesLengthRef = useRef(messages.length);
  const prevDocHashRef = useRef(docHash);
  const isInitialMountRef = useRef(true);

  // Auto-scroll handler: instant for initial load and document changes, smooth only when new message appended
  useEffect(() => {
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      prevMessagesLengthRef.current = messages.length;
      prevDocHashRef.current = docHash;
      if (messages.length > 0 && typeof messagesEndRef.current?.scrollIntoView === "function") {
        messagesEndRef.current.scrollIntoView({ behavior: "auto" });
      }
      return;
    }

    // Document switch: instant scroll
    if (prevDocHashRef.current !== docHash) {
      prevDocHashRef.current = docHash;
      prevMessagesLengthRef.current = messages.length;
      if (messages.length > 0 && typeof messagesEndRef.current?.scrollIntoView === "function") {
        messagesEndRef.current.scrollIntoView({ behavior: "auto" });
      }
      return;
    }

    // Smooth scroll only when a new message is appended (length increases), checking the last message's role
    if (messages.length > prevMessagesLengthRef.current) {
      const lastMessage = messages[messages.length - 1];
      if (
        lastMessage &&
        (lastMessage.role === "assistant" || lastMessage.role === "user") &&
        typeof messagesEndRef.current?.scrollIntoView === "function"
      ) {
        messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
      }
    }

    prevMessagesLengthRef.current = messages.length;
  }, [messages, docHash]);

  const handleUploadClick = () => {
    if (onUploadClick) {
      onUploadClick();
    } else if (fileInputRef?.current) {
      fileInputRef.current.click();
    } else {
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement | null;
      input?.click();
    }
  };

  const toggleCitationBlock = (msgId: string) => {
    setExpandedCitationBlocks((prev) => ({
      ...prev,
      [msgId]: !prev[msgId],
    }));
  };

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsStreaming(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isStreaming || effectiveStatus !== "ready" || !docHash) return;

    const trimmed = input.trim();
    if (!trimmed) return;

    if (input.length > 2000) {
      setError("Message exceeds maximum length of 2000 characters.");
      return;
    }

    setError(null);
    voice.cancelAutoSend();
    voice.stopSpeaking();
    const speakResponse = voice.voiceDraftRef.current;

    const userMessageText = input;
    const userMsg: MessageWithSources = {
      id: `user-${Date.now()}`,
      role: "user",
      content: userMessageText,
      scopeDocumentHashes: chatScope,
    };

    const assistantMsgId = `assistant-${Date.now()}`;
    const initialAssistantMsg: MessageWithSources = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      sources: [],
      scopeDocumentHashes: chatScope,
    };

    // Keep old turns visible, but exclude unchecked-paper context from new requests.
    const historyToSend: ChatMessage[] = messages.filter(m =>
      m.content.trim().length > 0 &&
      (!m.scopeDocumentHashes?.length || m.scopeDocumentHashes.every(hash => chatScope.includes(hash)))
    ).slice(-10).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMsg, initialAssistantMsg]);
    setIsStreaming(true);
    setInput("");

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      let completedContent = "";
      let completedSources: ChatSource[] = [];
      let completedVerification: AnswerVerification | undefined;
      await streamChat(
        {
          ...(chatScope.length > 1
            ? { doc_hashes: chatScope }
            : { doc_hash: chatScope[0] }),
          message: userMessageText,
          history: historyToSend,
          persona: personaMode,
          web_search: webSearch,
        },
        {
          onToken: (token) => {
            if (controller.signal.aborted) return;
            completedContent += token;
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === assistantMsgId
                  ? { ...msg, content: msg.content + token }
                  : msg
              )
            );
          },
          onSources: (sources) => {
            if (controller.signal.aborted) return;
            completedSources = sources;
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === assistantMsgId ? { ...msg, sources } : msg
              )
            );
          },
          onVerification: (verification) => {
            if (controller.signal.aborted) return;
            completedVerification = verification;
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === assistantMsgId ? { ...msg, verification } : msg
              )
            );
          },
          onDone: () => {
            if (controller.signal.aborted) return;
            const completedMessages = [
              ...messages,
              userMsg,
              {
                ...initialAssistantMsg,
                content: completedContent,
                sources: completedSources,
                verification: completedVerification,
              },
            ];
            setMessages(previous => previous.map(message => message.id === assistantMsgId
              ? { ...message, content: completedContent, sources: completedSources, verification: completedVerification }
              : message));
            onConversationComplete?.(completedMessages);
            voice.voiceDraftRef.current = false;
            if (speakResponse && !document.hidden) voice.speakReply(completedContent);
            setIsStreaming(false);
            abortControllerRef.current = null;
          },
          onError: (errDetail) => {
            if (controller.signal.aborted) return;
            setIsStreaming(false);
            abortControllerRef.current = null;
            setError(errDetail);
            setInput(userMessageText); // Retain user input so they can retry
          },
        },
        controller.signal
      );
    } catch (err) {
      setIsStreaming(false);
      abortControllerRef.current = null;
      if (!controller.signal.aborted) {
        const detail =
          err instanceof Error ? err.message : "Failed to stream chat response";
        setError(detail);
        setInput(userMessageText); // Retain user input so they can retry
      }
    }
  };

  return (
    <div
      data-testid="chat-panel"
      className="flex flex-col h-full border border-border-subtle rounded-2xl bg-surface-panel shadow-sm overflow-hidden transition-colors duration-150"
    >
      {/* Header */}
      <div className="px-4 sm:px-5 py-3 border-b border-border-subtle flex items-center justify-between bg-surface-panel flex-shrink-0">
        <h2 className="text-sm font-semibold text-text-primary flex items-center gap-2">
          <Bot className="w-4 h-4 text-blue-600 dark:text-accent-blue" />
          Paper Q&A Chat
        </h2>
        {chatScope.length > 1 && !isStreaming && (
          <span className="text-xs text-text-muted">
            Chatting with {chatScope.length} papers
          </span>
        )}
        {isStreaming && (
          <span className="flex items-center gap-1.5 text-xs text-blue-600 dark:text-accent-blue font-medium">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Generating response...
          </span>
        )}
      </div>

      {/* Message List */}
      <div
        data-testid="chat-messages-container"
        className="flex-1 p-3.5 sm:p-5 overflow-y-auto space-y-4 min-h-0 bg-bg-base/40"
      >
        {messages.length > 0 ? (
          messages.map((msg) => {
            const messageScope = msg.scopeDocumentHashes ?? [];
            const hasSources =
              msg.role === "assistant" &&
              Boolean(msg.sources && msg.sources.length > 0);
            const msgSources = msg.sources || [];
            const isBlockExpanded = Boolean(expandedCitationBlocks[msg.id]);
            const verification = msg.verification;
            const verificationLabel =
              verification?.status === "fully_supported"
                ? "Fully supported"
                : verification?.status === "partially_supported"
                  ? "Partially supported"
                  : "Unsupported claims found";

            return (
              <div
                key={msg.id}
                className={`flex flex-col gap-2 ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                {msg.role === "assistant" && messageScope.length > 0 &&
                  (messageScope.length !== chatScope.length ||
                    !messageScope.every(hash => chatScope.includes(hash))) && (
                  <p className="text-[11px] text-text-secondary">
                    Earlier paper selection · {messageScope.length} {messageScope.length === 1 ? "paper" : "papers"}
                  </p>
                )}
                {/* Message Bubble */}
                <div
                  className={`flex gap-2.5 max-w-[85%] ${
                    msg.role === "user"
                      ? "bg-blue-600 text-white rounded-2xl rounded-tr-sm px-4 py-2.5 shadow-sm"
                      : "bg-surface-elevated text-text-primary border border-border-subtle rounded-2xl rounded-tl-sm px-4 py-2.5 shadow-sm"
                  }`}
                >
                  {msg.role === "assistant" && (
                    <Bot className="w-4 h-4 text-text-secondary mt-0.5 flex-shrink-0" />
                  )}
                  {msg.role === "user" && (
                    <User className="w-4 h-4 text-blue-200 mt-0.5 flex-shrink-0" />
                  )}
                  <div className="text-sm leading-relaxed min-w-0 flex-1">
                    {msg.content ? (
                      <MarkdownRenderer content={msg.content} />
                    ) : (
                      <span>
                        {isStreaming && msg.role === "assistant" ? "..." : ""}
                      </span>
                    )}
                  </div>
                </div>

                {msg.role === "assistant" && verification && (
                  <details
                    data-testid="answer-verification"
                    className="w-full max-w-[85%] rounded-lg border border-border-subtle bg-surface-panel px-3 py-2 text-xs"
                  >
                    <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-text-secondary">
                      {verification.status === "fully_supported" ? (
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
                      )}
                      Evidence check: {verificationLabel}
                    </summary>
                    <div className="mt-2 space-y-2 border-t border-border-subtle pt-2">
                      {verification.claims.map((claim, claimIndex) => (
                        <div key={`${msg.id}-claim-${claimIndex}`}>
                          <p className="text-text-primary">{claim.claim}</p>
                          <p className="mt-0.5 text-text-secondary">
                            {claim.support.replaceAll("_", " ")}
                            {claim.sources.map((source, sourceIndex) =>
                              source.page_number === null ? (
                                <span key={sourceIndex}>
                                  {` · ${source.document_title || "Source"}`}
                                </span>
                              ) : (
                                <button
                                  key={sourceIndex}
                                  type="button"
                                  onClick={() =>
                                    onOpenSource?.(
                                      source.doc_hash,
                                      source.page_number as number
                                    )
                                  }
                                  className="ml-1 underline decoration-dotted underline-offset-2 hover:text-blue-600"
                                >
                                  {source.document_title
                                    ? `${source.document_title}, page ${source.page_number}`
                                    : `page ${source.page_number}`}
                                </button>
                              )
                            )}
                          </p>
                        </div>
                      ))}
                    </div>
                  </details>
                )}

                {/* Citation block beneath the message */}
                {hasSources && (
                  <div
                    data-testid="citation-block"
                    className="w-full max-w-[85%] mt-1 pl-3 sm:pl-4"
                  >
                    <button
                      type="button"
                      onClick={() => toggleCitationBlock(msg.id)}
                      aria-expanded={isBlockExpanded}
                      className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary hover:text-text-primary transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-blue rounded py-1 px-1.5"
                    >
                      <span>Sources ({msgSources.length})</span>
                      {isBlockExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {isBlockExpanded && (
                      <div
                        data-testid="message-sources"
                        className="mt-2 space-y-2"
                      >
                        {msgSources.map((source, idx) => (
                          <SourceCard
                            key={idx}
                            source={source}
                            index={idx}
                            initiallyExpanded={true}
                            onOpenSource={(source) => {
                              if (source.page_number !== null) {
                                onOpenSource?.(source.doc_hash, source.page_number);
                              }
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        ) : effectiveStatus === "none" ? (
          <div
            data-testid="chat-zero-state"
            className="flex flex-col items-center justify-center h-full min-h-0 text-center p-6"
          >
            {/* Desktop Zero-State: clean guidance line with high contrast */}
            <div
              data-testid="chat-desktop-zero-state"
              className="hidden lg:flex flex-col items-center justify-center max-w-md mx-auto"
            >
              <p className="text-sm sm:text-base font-medium text-slate-700 dark:text-slate-300 leading-relaxed">
                Upload a research paper from the sidebar to begin analysis and Q&A.
              </p>
            </div>

            {/* Mobile & Compact Zero-State: centered card with upload button */}
            <div
              data-testid="chat-upload-card"
              className="lg:hidden max-w-sm w-full bg-surface-elevated border border-border-subtle rounded-2xl p-6 sm:p-8 shadow-sm flex flex-col items-center text-center"
            >
              <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-accent-blue/10 text-blue-600 dark:text-accent-blue flex items-center justify-center mb-4 border border-blue-100 dark:border-accent-blue/20">
                <UploadCloud className="w-6 h-6" />
              </div>
              <h3 className="text-base sm:text-lg font-semibold text-text-primary mb-2">
                Upload a Research Paper
              </h3>
              <p className="text-sm text-text-secondary mb-6 leading-relaxed">
                A research paper must be uploaded before questions can be asked.
              </p>
              <button
                type="button"
                onClick={handleUploadClick}
                aria-label="Upload Research Paper"
                data-testid="upload-research-paper-button"
                className="inline-flex lg:hidden items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white dark:bg-accent-blue dark:hover:bg-blue-400 dark:text-black font-semibold text-sm transition-all focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:focus:ring-offset-black shadow-sm active:scale-95"
              >
                <UploadCloud className="w-4 h-4" />
                Upload Research Paper
              </button>
            </div>
          </div>
        ) : effectiveStatus === "indexing" ? (
          <div
            data-testid="chat-indexing-state"
            className="flex flex-col items-center justify-center h-full min-h-0 text-center text-text-muted p-6"
          >
            <Loader2 className="w-8 h-8 animate-spin text-blue-600 dark:text-accent-blue mb-3" />
            <h3 className="text-base font-semibold text-text-primary mb-1">
              Indexing paper chunks...
            </h3>
            <p className="text-sm font-medium text-text-secondary">
              Please wait while the document is indexed.
            </p>
          </div>
        ) : (
          <div
            data-testid="chat-empty-state"
            className="flex flex-col items-center justify-center h-full min-h-0 text-center text-text-muted p-6"
          >
            <div className="text-4xl mb-3">👋</div>
            <h3 className="text-lg font-semibold text-text-primary mb-1">
              Let&apos;s start your Research...
            </h3>
            <p className="text-sm font-medium text-text-secondary">
              {isMultiPaperScope
                ? `Ask, compare, or synthesize across ${chatScope.length} selected papers.`
                : "Ask a question about this paper."}
            </p>
            <p className="text-xs text-text-muted mt-1 max-w-xs">
              Answers are grounded strictly in the selected {isMultiPaperScope ? "papers" : "paper"} with paper and page citations.
            </p>

            {/* Mobile Centered Suggestions (lg:hidden) */}
            <div
              data-testid="mobile-centered-chips"
              className="lg:hidden w-full max-w-sm mt-5 flex flex-col gap-2 text-left"
            >
              <p className="text-xs font-semibold text-text-secondary uppercase tracking-wider text-center mb-0.5">
                {personaMode === "reader" ? "Reader Suggestions" : "Author Suggestions"}
              </p>
              {suggestionChips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  data-testid={`mobile-chip-${chip.id}`}
                  onClick={() => handleSelectChip(chip.fullText)}
                  className="w-full text-left text-xs p-3 rounded-xl bg-surface-elevated hover:bg-surface-pill border border-border-subtle text-text-primary shadow-xs transition-all active:scale-[0.99] focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-blue"
                >
                  <span className="font-semibold text-blue-600 dark:text-accent-blue mr-1.5 block sm:inline">
                    {chip.label}:
                  </span>
                  <span>{chip.fullText}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* In-list Error state */}
        {error && (
          <div
            role="alert"
            data-testid="chat-error"
            className="flex items-start gap-2.5 p-3.5 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-xl"
          >
            <AlertCircle className="w-4 h-4 flex-shrink-0 text-red-600 dark:text-red-400 mt-0.5" />
            <div className="flex-1">
              <span className="font-semibold text-red-800 dark:text-red-200">
                Chat error:{" "}
              </span>
              <span className="whitespace-pre-wrap">{error}</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Suggestion Chips Bar (Desktop row + Mode Toggle) */}
      {effectiveStatus === "ready" && (
        <div
          data-testid="suggestion-chips-bar"
          className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 border-t border-border-subtle bg-surface-panel flex-shrink-0"
        >
          {/* Accessible Mode Toggle (role="tablist") */}
          <div
            role="tablist"
            aria-label="Suggestion persona"
            data-testid="persona-tablist"
            className="inline-flex items-center p-0.5 rounded-lg bg-surface-elevated border border-border-subtle flex-shrink-0"
          >
            <button
              ref={readerTabRef}
              role="tab"
              id="tab-reader"
              aria-selected={personaMode === "reader"}
              aria-controls="chips-reader-panel"
              tabIndex={personaMode === "reader" ? 0 : -1}
              onClick={() => setPersonaMode("reader")}
              onKeyDown={(e) => handlePersonaKeyDown(e, "reader")}
              className={`min-h-[44px] lg:min-h-0 px-2.5 py-0.5 rounded-md text-xs font-medium transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-blue ${
                personaMode === "reader"
                  ? "bg-surface-panel text-blue-600 dark:text-accent-blue shadow-xs font-semibold"
                  : "text-text-muted hover:text-text-secondary"
              }`}
            >
              Reader
            </button>
            <button
              ref={authorTabRef}
              role="tab"
              id="tab-author"
              aria-selected={personaMode === "author"}
              aria-controls="chips-author-panel"
              tabIndex={personaMode === "author" ? 0 : -1}
              onClick={() => setPersonaMode("author")}
              onKeyDown={(e) => handlePersonaKeyDown(e, "author")}
              className={`min-h-[44px] lg:min-h-0 px-2.5 py-0.5 rounded-md text-xs font-medium transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-blue ${
                personaMode === "author"
                  ? "bg-surface-panel text-blue-600 dark:text-accent-blue shadow-xs font-semibold"
                  : "text-text-muted hover:text-text-secondary"
              }`}
            >
              Author
            </button>
          </div>

          <button
            type="button"
            data-testid="mobile-suggestions-toggle"
            onClick={() => setIsMobileSuggestionsOpen((prev) => !prev)}
            aria-expanded={isMobileSuggestionsOpen}
            aria-label="Toggle suggestions"
            className="lg:hidden inline-flex items-center gap-1 px-3 min-h-[44px] rounded-lg text-xs text-text-secondary hover:bg-surface-pill focus-visible:ring-2 focus-visible:ring-accent-blue"
          >
            <Sparkles className="w-3.5 h-3.5" /> Suggestions
          </button>

          {/* Desktop Single Row of Short Chip Labels */}
          <div
            id={personaMode === "reader" ? "chips-reader-panel" : "chips-author-panel"}
            data-testid="desktop-suggestion-chips"
            className="hidden lg:flex flex-wrap items-center gap-1.5 flex-1 min-w-0 justify-end"
          >
            {suggestionChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                data-testid={`desktop-chip-${chip.id}`}
                title={chip.fullText}
                onClick={() => handleSelectChip(chip.fullText)}
                className="truncate text-xs px-2.5 py-1 rounded-full bg-surface-elevated hover:bg-surface-pill border border-border-subtle text-text-secondary hover:text-text-primary transition-all font-medium focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-blue max-w-[220px]"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Mobile Lightweight Suggestions Panel (when opened via Suggestions button) */}
      {effectiveStatus === "ready" && isMobileSuggestionsOpen && (
        <div
          data-testid="mobile-suggestions-panel"
          className="lg:hidden p-3 border-t border-border-subtle bg-surface-elevated/95 shadow-md flex flex-col gap-2 flex-shrink-0 animate-in fade-in slide-in-from-bottom-2 duration-150"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-text-secondary">
              {personaMode === "reader" ? "Reader Suggestions" : "Author Suggestions"}
            </span>
            <button
              type="button"
              onClick={() => setIsMobileSuggestionsOpen(false)}
              aria-label="Close suggestions"
              className="text-xs text-text-muted hover:text-text-primary px-1.5 py-0.5 rounded"
            >
              Close
            </button>
          </div>
          <div className="flex flex-col gap-1.5">
            {suggestionChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => {
                  handleSelectChip(chip.fullText);
                  setIsMobileSuggestionsOpen(false);
                }}
                className="w-full text-left text-xs p-2.5 rounded-xl bg-surface-panel hover:bg-surface-pill border border-border-subtle text-text-primary transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-blue"
              >
                <span className="font-semibold text-blue-600 dark:text-accent-blue mr-1">
                  {chip.label}:
                </span>
                <span>{chip.fullText}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Input area */}
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        className="p-2.5 sm:p-4 border-t border-border-subtle bg-surface-panel flex-shrink-0 w-full"
      >
        <div className="mb-2 space-y-1 text-xs text-text-secondary" aria-live="polite">
          {voice.listening && <div className="flex flex-wrap items-center gap-2">
            <span>Listening… Pause for 3 seconds to send.</span>
            <button type="button" onClick={() => voice.cancelRecording()} className="min-h-[44px] px-2 underline">Cancel recording</button>
          </div>}
          {voice.seconds !== null && <div className="flex flex-wrap items-center gap-2">
            <span>Sending after {voice.seconds} seconds without new speech. Edit to cancel.</span>
            <button type="button" onClick={voice.cancelAutoSend} className="min-h-[44px] px-2 underline">Cancel auto-send</button>
          </div>}
          {voice.notice && <p>{voice.notice}</p>}
          {voice.speaking && <button type="button" onClick={voice.stopSpeaking} className="min-h-[44px] px-2 underline">Stop speaking</button>}
          {(voice.replay || voice.listening || voice.speaking) && <><label className="flex flex-wrap items-center gap-2">
            Answer voice
            <select value={voice.selectedVoiceURI} onChange={(event) => voice.setSelectedVoiceURI(event.target.value)}
              disabled={!voice.compatibleVoices.length || voice.speaking}
              className="min-h-[44px] min-w-0 max-w-full rounded-lg border border-border-subtle bg-surface-panel px-2 text-text-primary disabled:opacity-60">
              {!voice.compatibleVoices.length && <option value="">No compatible voice</option>}
              {voice.compatibleVoices.map((option) => <option key={option.voiceURI} value={option.voiceURI}>{option.name} ({option.lang}) · {option.localService ? "On-device" : "Online"}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 min-h-[44px]">
            <input type="checkbox" checked={voice.allowOnlineVoices}
              onChange={(event) => voice.setAllowOnlineVoices(event.target.checked)} />
            Allow online voices
          </label>
          <p>Online voices may send answer text, including paper details, to the browser’s speech provider. This adds no OpenAI speech API calls.</p>
          </>}
          {voice.playbackHint && <p>{voice.playbackHint}</p>}
          {voice.replay && <button type="button" disabled={!voice.canReplay} onClick={() => voice.speakReply(voice.replay)} className="min-h-[44px] px-2 underline disabled:opacity-50 disabled:cursor-not-allowed">Play answer</button>}
        </div>
        <div className="relative flex items-end gap-2 w-full">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => {
              voice.cancelAutoSend();
              if (!e.target.value.trim()) voice.voiceDraftRef.current = false;
              setInput(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(min-width: 1024px)").matches) {
                e.preventDefault();
                void handleSubmit(e);
              }
            }}
            placeholder={
              isStreaming
                ? "Waiting for response..."
                : effectiveStatus === "none"
                ? "Upload a research paper first to ask questions..."
                : effectiveStatus === "indexing"
                ? "Indexing paper chunks, please wait..."
                : isMultiPaperScope
                ? "Ask across the selected papers..."
                : "Ask any question about this paper..."
            }
            disabled={isStreaming || effectiveStatus !== "ready"}
            maxLength={2000}
            rows={1}
            aria-label="Question about selected papers"
            className="flex-1 min-w-0 min-h-[44px] lg:min-h-[74px] max-h-[calc(4lh+1.25rem+2px)] sm:max-h-[calc(4lh+1.5rem+2px)] lg:max-h-[calc(5lh+1.5rem+2px)] overflow-y-auto leading-6 sm:leading-6 resize-none rounded-2xl border border-border-subtle p-2.5 sm:p-3 text-base sm:text-sm focus:border-accent-blue focus:outline-none focus:ring-1 focus:ring-accent-blue disabled:bg-surface-elevated disabled:text-slate-600 dark:disabled:text-slate-300 placeholder:text-slate-500 dark:placeholder:text-slate-400 bg-surface-panel text-text-primary shadow-sm"
          />

          <button
            type="button"
            aria-label={voice.listening ? "Stop recording" : "Start voice question"}
            aria-pressed={voice.listening}
            title="Browser speech may send audio to your browser vendor. Pause for 3 seconds to send automatically. Editing cancels recording and auto-send."
            disabled={isStreaming || effectiveStatus !== "ready"}
            onClick={() => voice.listening ? voice.stopRecording() : voice.startRecording(input)}
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full border border-border-subtle disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-accent-blue ${voice.listening ? "bg-red-600 text-white" : "bg-surface-pill text-text-primary"}`}
          >
            {voice.listening ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          {isStreaming ? (
            <button
              type="button"
              onClick={handleStop}
              aria-label="Stop generation"
              className="p-3 bg-red-600 hover:bg-red-700 text-white rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-1 flex items-center justify-center flex-shrink-0 min-h-[44px] min-w-[44px] shadow-sm"
            >
              <Square className="w-4 h-4 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={isStreaming || effectiveStatus !== "ready" || !input.trim()}
              aria-label="Send message"
              className="p-3 bg-blue-600 hover:bg-blue-700 dark:bg-accent-blue dark:hover:bg-blue-400 dark:text-black disabled:opacity-50 disabled:hover:bg-blue-600 dark:disabled:hover:bg-accent-blue text-white rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 flex items-center justify-center flex-shrink-0 min-h-[44px] min-w-[44px] shadow-sm"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-[11px] text-text-muted">
          <label className={`inline-flex items-center gap-2 min-h-[44px] cursor-pointer ${webSearch ? "text-blue-600 dark:text-accent-blue" : "text-text-secondary"}`}>
            <input type="checkbox" checked={webSearch} disabled={isStreaming || effectiveStatus !== "ready"}
              onChange={(event) => setWebSearch(event.target.checked)} />
            Search the web
          </label>
          <span role="status" className="min-w-0">
            {chatScope.length} {chatScope.length === 1 ? "paper" : "papers"} selected · {webSearch ? "Paper + web" : "Paper only"}
          </span>
          <details className="relative ml-auto">
            <summary aria-label="About web search" className="cursor-pointer min-h-[44px] inline-flex items-center px-2 rounded focus-visible:ring-2 focus-visible:ring-accent-blue">Help</summary>
            <p className="absolute bottom-full right-0 z-10 mb-2 w-64 max-w-[70vw] rounded-xl border border-border-subtle bg-surface-panel p-3 shadow-lg text-xs leading-relaxed">
              Enhance your paper answer with web research. Selected papers and recent chat help
              form a short search query; paper text and chat history are not sent to web search.
              Web search uses additional API credits. Voice uses browser speech services,
              which may send audio to your browser vendor. Pause for 3 seconds to send
              automatically; editing stops recording and cancels auto-send. Voice questions receive
              spoken answers automatically when a permitted voice is available. Online voices
              require the Allow online voices setting and may send answer text to a speech provider.
            </p>
          </details>
          {input.length >= 1800 && <span className="font-mono" aria-live="polite">{input.length}/2000</span>}
        </div>
      </form>
    </div>
  );
}
