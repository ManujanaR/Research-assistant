"use client";

import { useEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from "react";

type Panel = "source" | "summary";
type Widths = Record<Panel, number>;
const DEFAULTS: Widths = { source: 280, summary: 360 };
const MIN: Widths = { source: 240, summary: 280 };
const MAX: Widths = { source: 480, summary: 700 };
const STORAGE_KEY = "research-assistant-panel-widths";

export function fitPanelWidths(widths: Widths, available: number): Widths {
  const source = Math.max(MIN.source, Math.min(widths.source, MAX.source, available - MIN.summary - 360));
  const summary = Math.max(MIN.summary, Math.min(widths.summary, MAX.summary, available - source - 360));
  return { source, summary };
}

export function usePanelWidths(container: HTMLDivElement | null) {
  const [widths, setWidths] = useState(DEFAULTS);
  const [available, setAvailable] = useState(1024);
  const current = useRef(widths);
  const size = useRef(1024);
  const drag = useRef<{ panel: Panel; startX: number; startWidth: number; cursor: string; selection: string } | null>(null);

  const save = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(current.current)); } catch { /* Storage may be disabled. */ }
  };
  const finish = () => {
    if (!drag.current) return;
    document.body.style.cursor = drag.current.cursor;
    document.body.style.userSelect = drag.current.selection;
    drag.current = null;
  };

  useEffect(() => {
    if (!container) return;
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      if (stored && typeof stored.source === "number" && Number.isFinite(stored.source)
        && typeof stored.summary === "number" && Number.isFinite(stored.summary)) {
        current.current = fitPanelWidths(stored, MAX.source + MAX.summary + 360);
        setWidths(current.current);
      }
    } catch { /* Invalid saved widths use the defaults. */ }
    const measure = () => {
      const width = container.getBoundingClientRect().width || window.innerWidth;
      if (width < 1024) return;
      size.current = width;
      setAvailable(width);
      current.current = fitPanelWidths(current.current, width);
      setWidths(current.current);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(container);
    window.addEventListener("resize", measure);
    window.addEventListener("blur", finish);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("blur", finish);
      finish();
    };
  }, [container]);

  const resize = (panel: Panel, value: number, persist = true) => {
    const other = panel === "source" ? "summary" : "source";
    const maximum = Math.min(MAX[panel], size.current - current.current[other] - 360);
    current.current = { ...current.current, [panel]: Math.max(MIN[panel], Math.min(value, maximum)) };
    setWidths(current.current);
    if (persist) save();
  };
  const separator = (panel: Panel) => ({
    role: "separator" as const,
    tabIndex: 0,
    "aria-label": `Resize ${panel === "source" ? "Sources" : "Summary"} panel`,
    "aria-orientation": "vertical" as const,
    "aria-controls": `desktop-${panel}-panel`,
    "aria-valuemin": MIN[panel],
    "aria-valuemax": Math.min(MAX[panel], available - widths[panel === "source" ? "summary" : "source"] - 360),
    "aria-valuenow": widths[panel],
    className: "relative z-10 w-2 -mx-1 flex-shrink-0 cursor-col-resize touch-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-blue",
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      finish();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      drag.current = { panel, startX: event.clientX, startWidth: current.current[panel], cursor: document.body.style.cursor, selection: document.body.style.userSelect };
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      const active = drag.current;
      if (active?.panel !== panel) return;
      resize(panel, active.startWidth + (event.clientX - active.startX) * (panel === "source" ? 1 : -1), false);
    },
    onPointerUp: () => { if (drag.current) save(); finish(); },
    onPointerCancel: finish,
    onLostPointerCapture: finish,
    onDoubleClick: () => resize(panel, DEFAULTS[panel]),
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Home") {
        event.preventDefault();
        resize(panel, DEFAULTS[panel]);
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        resize(panel, widths[panel] + (event.key === "ArrowRight" ? 20 : -20) * (panel === "source" ? 1 : -1));
      }
    },
  });
  return { widths, separator };
}
