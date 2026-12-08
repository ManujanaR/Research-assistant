"use client";

import React, { useEffect, useRef, useState } from "react";
import { MoreVertical } from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";
import { PwaInstallControl } from "./PwaInstallControl";

export function HeaderSecondaryActions() {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const close = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen]);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((value) => !value)}
        className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-surface-panel text-text-secondary hover:bg-surface-pill-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:hidden"
      >
        <MoreVertical className="h-4 w-4" />
      </button>
      <div
        data-testid="secondary-header-actions"
        role={isOpen ? "menu" : undefined}
        onClick={() => setIsOpen(false)}
        className={`${isOpen ? "flex" : "hidden"} absolute right-0 top-12 z-50 items-center gap-1.5 rounded-2xl border border-border-subtle bg-surface-panel p-2 shadow-xl sm:static sm:flex sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none`}
      >
        <PwaInstallControl />
        <ThemeToggle />
      </div>
    </div>
  );
}
