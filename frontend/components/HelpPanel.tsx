"use client";

import React, { useEffect, useRef, useCallback, useState } from "react";
import { createPortal } from "react-dom";
import {
  X,
  BookOpen,
  FileText,
  MessageSquare,
  Quote,
  FileDown,
  User,
  AlertTriangle,
} from "lucide-react";

export interface HelpPanelProps {
  isOpen: boolean;
  onClose: () => void;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
}

export function HelpPanel({ isOpen, onClose, triggerRef }: HelpPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const triggerElementRef = useRef<HTMLElement | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleClose = useCallback(() => {
    onClose();
    // Restore focus to HelpButton
    if (triggerRef?.current) {
      triggerRef.current.focus();
    } else if (triggerElementRef.current) {
      triggerElementRef.current.focus();
    }
  }, [onClose, triggerRef]);

  // Capture currently focused element on open and restore on close
  useEffect(() => {
    if (isOpen) {
      triggerElementRef.current = (triggerRef?.current || document.activeElement) as HTMLElement | null;
      const timer = setTimeout(() => {
        closeBtnRef.current?.focus();
      }, 30);
      return () => clearTimeout(timer);
    }
  }, [isOpen, triggerRef]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handleClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, handleClose]);

  // Focus trap for Tab key
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab" || !panelRef.current) return;

    const focusableElements = panelRef.current.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );

    if (!focusableElements || focusableElements.length === 0) {
      e.preventDefault();
      return;
    }

    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];

    if (e.shiftKey) {
      if (document.activeElement === firstElement || document.activeElement === panelRef.current) {
        e.preventDefault();
        lastElement.focus();
      }
    } else {
      if (document.activeElement === lastElement) {
        e.preventDefault();
        firstElement.focus();
      }
    }
  };

  if (!isOpen) {
    return null;
  }

  const content = (
    <div className="fixed inset-0 z-50 overflow-hidden" role="presentation">
      {/* Backdrop */}
      <div
        data-testid="help-panel-backdrop"
        aria-hidden="true"
        onClick={handleClose}
        className="fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity animate-in fade-in duration-200"
      />

      {/* Responsive Dialog Panel: Bottom sheet below lg (1024px), Right drawer on lg and above */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-panel-title"
        data-testid="help-panel"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className="fixed z-50 bg-surface-panel text-text-primary shadow-2xl transition-all duration-200 flex flex-col overflow-hidden outline-none
          inset-x-0 bottom-0 max-h-[85vh] w-full rounded-t-2xl border-t border-border-subtle
          lg:inset-y-0 lg:right-0 lg:left-auto lg:bottom-auto lg:h-full lg:max-h-full lg:w-[440px] lg:rounded-none lg:border-t-0 lg:border-l"
      >
        {/* Mobile handle indicator */}
        <div className="pt-2.5 pb-1 flex justify-center lg:hidden flex-shrink-0">
          <div className="w-12 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border-subtle flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-accent-blue/10 flex items-center justify-center text-blue-600 dark:text-accent-blue flex-shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <h2
              id="help-panel-title"
              data-testid="help-panel-title"
              className="text-lg font-semibold text-text-primary tracking-tight"
            >
              How to use this
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={handleClose}
            aria-label="Close"
            data-testid="help-panel-close-btn"
            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-pill-hover transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body: Seven Ordered Sections */}
        <div className="flex-1 overflow-y-auto px-5 py-6 space-y-6">
          {/* Section 1: Add papers */}
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-md bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-accent-blue flex items-center justify-center flex-shrink-0">
                <FileText className="w-3.5 h-3.5" />
              </div>
              <h3 className="text-sm font-semibold text-text-primary">
                Add papers
              </h3>
            </div>
            <p className="text-sm text-text-secondary leading-relaxed pl-8">
              Upload 1–5 text-based PDFs, up to 20 MB each. Scanned PDFs must have searchable text or be processed with OCR first.
            </p>
          </section>

          {/* Section 2: Control the workspace */}
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-md bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
                <BookOpen className="w-3.5 h-3.5" />
              </div>
              <h3 className="text-sm font-semibold text-text-primary">
                Control the workspace
              </h3>
            </div>
            <p className="text-sm text-text-secondary leading-relaxed pl-8">
              Check papers to include them in chat and export. Click a paper name to view its PDF and summary. Unrelated papers can stay in the workspace without being selected for the same question.
            </p>
          </section>

          {/* Section 3: Read and verify */}
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-md bg-purple-50 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400 flex items-center justify-center flex-shrink-0">
                <MessageSquare className="w-3.5 h-3.5" />
              </div>
              <h3 className="text-sm font-semibold text-text-primary">
                Read and verify
              </h3>
            </div>
            <p className="text-sm text-text-secondary leading-relaxed pl-8">
              Choose each paper from the summary dropdown, open the original PDF, and review its credibility signals. Verify answers using the cited paper name, page, and excerpt.
            </p>
          </section>

          {/* Section 4: Ask questions */}
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-md bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0">
                <Quote className="w-3.5 h-3.5" />
              </div>
              <h3 className="text-sm font-semibold text-text-primary">
                Ask questions
              </h3>
            </div>
            <p className="text-sm text-text-secondary leading-relaxed pl-8">
              Reader mode explains, summarizes, and compares. Author mode critiques methodology, separates stated limitations from grounded analysis, and suggests improvements. With multiple papers checked, ask comparison or synthesis questions.
            </p>
          </section>

          {/* Section 5: Exporting */}
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-md bg-cyan-50 dark:bg-cyan-900/30 text-cyan-600 dark:text-cyan-400 flex items-center justify-center flex-shrink-0">
                <FileDown className="w-3.5 h-3.5" />
              </div>
              <h3 className="text-sm font-semibold text-text-primary">
                Exporting
              </h3>
            </div>
            <p className="text-sm text-text-secondary leading-relaxed pl-8">
              Generate an editable Word .docx report from the checked papers and relevant conversation. Multi-paper reports keep summaries separate and label transcript sources by paper and page.
            </p>
          </section>

          {/* Section 6: Account */}
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-md bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center flex-shrink-0">
                <User className="w-3.5 h-3.5" />
              </div>
              <h3 className="text-sm font-semibold text-text-primary">
                Session and privacy
              </h3>
            </div>
            <p className="text-sm text-text-secondary leading-relaxed pl-8">
              Documents are scoped to your signed-in account, but the current workspace and chat are browser-session state and may be lost when you refresh or close the page. Use Export before leaving if you need a copy.
            </p>
          </section>

          {/* Section 7: Limits */}
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-md bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-3.5 h-3.5" />
              </div>
              <h3 className="text-sm font-semibold text-text-primary">
                Limits
              </h3>
            </div>
            <ul className="text-sm text-text-secondary space-y-1.5 list-disc pl-12 leading-relaxed">
              <li>Up to 5 papers per workspace and 20 MB per file</li>
              <li>2000 characters per message</li>
              <li>Answers use selected papers, not general web search</li>
              <li>Missing evidence is reported instead of invented</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );

  if (mounted && typeof document !== "undefined") {
    return createPortal(content, document.body);
  }

  return content;
}
