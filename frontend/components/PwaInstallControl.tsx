"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Download, RefreshCw, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function PwaInstallControl() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [instructions, setInstructions] = useState<"ios" | "browser" | null>(null);
  const [installed, setInstalled] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches
      || ("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
    setInstalled(standalone);

    const capturePrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const markInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", capturePrompt);
    window.addEventListener("appinstalled", markInstalled);

    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).then((registration) => {
        if (registration.waiting) setWaitingWorker(registration.waiting);
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          worker?.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              setWaitingWorker(registration.waiting || worker);
            }
          });
        });
      }).catch(() => undefined);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", capturePrompt);
      window.removeEventListener("appinstalled", markInstalled);
    };
  }, []);

  const install = async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
      setInstallPrompt(null);
      return;
    }
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    setInstructions(isIos ? "ios" : "browser");
  };

  const update = () => {
    waitingWorker?.postMessage("SKIP_WAITING");
    navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload(), { once: true });
  };

  return (
    <>
      {!installed && (
        <button
          type="button"
          onClick={install}
          aria-label="Install app"
          title="Install app"
          className="flex h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-border-subtle bg-surface-panel px-3 text-text-secondary hover:bg-surface-pill-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <Download className="h-4 w-4" />
          <span className="hidden text-xs font-medium lg:inline">Install</span>
        </button>
      )}

      {instructions && createPortal(
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" onClick={() => setInstructions(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="install-title" onClick={(event) => event.stopPropagation()} className="w-full max-w-sm rounded-2xl border border-border-subtle bg-surface-panel p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-3"><h2 id="install-title" className="font-semibold">Install Research Assistant</h2><button type="button" onClick={() => setInstructions(null)} aria-label="Close install instructions"><X className="h-5 w-5" /></button></div>
            <p className="mt-3 text-sm text-text-secondary">
              {instructions === "ios"
                ? "In Safari, tap Share, then Add to Home Screen. Enable Open as Web App if that option is shown."
                : "Open your browser menu and choose Install app or Add to Home screen. Older browsers may create a shortcut instead."}
            </p>
          </div>
        </div>, document.body
      )}

      {waitingWorker && createPortal(
        <div role="status" className="fixed bottom-4 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-3 rounded-xl border border-border-subtle bg-surface-panel px-4 py-3 text-sm shadow-xl">
          <span>A new version is available.</span>
          <button type="button" onClick={update} className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-accent-blue"><RefreshCw className="h-4 w-4" />Update now</button>
        </div>, document.body
      )}
    </>
  );
}
