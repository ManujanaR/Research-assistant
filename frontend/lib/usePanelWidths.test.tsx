import React, { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fitPanelWidths, usePanelWidths } from "./usePanelWidths";

let width = 1600;
const key = "research-assistant-panel-widths";
function Panels() {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const { widths, separator } = usePanelWidths(element);
  return <div ref={setElement}>
    <aside data-testid="source" style={{ width: widths.source }} />
    <div {...separator("source")} />
    <div {...separator("summary")} />
    <aside data-testid="summary" style={{ width: widths.summary }} />
  </div>;
}
beforeEach(() => {
  localStorage.clear();
  width = 1600;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => ({ width } as DOMRect));
  vi.stubGlobal("PointerEvent", MouseEvent);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("drags both invisible dividers and saves on release, preserving a minimum chat width", () => {
  render(<Panels />);
  const source = screen.getByRole("separator", { name: "Resize Sources panel" });
  const summary = screen.getByRole("separator", { name: "Resize Summary panel" });
  Object.defineProperty(source, "setPointerCapture", { value: vi.fn() });
  Object.defineProperty(summary, "setPointerCapture", { value: vi.fn() });
  fireEvent.pointerDown(source, { button: 0, clientX: 280 });
  fireEvent.pointerMove(source, { clientX: 400 });
  expect(screen.getByTestId("source").style.width).toBe("400px");
  expect(localStorage.getItem(key)).toBeNull();
  expect(document.body.style.cursor).toBe("col-resize");
  fireEvent.pointerUp(source);
  expect(JSON.parse(localStorage.getItem(key)!).source).toBe(400);
  expect(document.body.style.cursor).toBe("");
  fireEvent.pointerDown(summary, { button: 0, clientX: 1240 });
  fireEvent.pointerMove(summary, { clientX: 100 });
  fireEvent.pointerUp(summary);
  expect(screen.getByTestId("summary").style.width).toBe("700px");
  width = 1024;
  fireEvent(window, new Event("resize"));
  const sourceWidth = parseInt(screen.getByTestId("source").style.width);
  const summaryWidth = parseInt(screen.getByTestId("summary").style.width);
  expect(1024 - sourceWidth - summaryWidth).toBeGreaterThanOrEqual(360);
  expect(sourceWidth).toBeGreaterThanOrEqual(240);
  expect(summaryWidth).toBeGreaterThanOrEqual(280);
  expect(screen.queryByRole("button")).toBeNull();
});

it("supports keyboard movement and resets without visible buttons", () => {
  render(<Panels />);
  const source = screen.getByRole("separator", { name: "Resize Sources panel" });
  const summary = screen.getByRole("separator", { name: "Resize Summary panel" });
  fireEvent.keyDown(source, { key: "ArrowRight" });
  expect(source.getAttribute("aria-valuenow")).toBe("300");
  fireEvent.keyDown(summary, { key: "ArrowRight" });
  expect(summary.getAttribute("aria-valuenow")).toBe("340");
  fireEvent.doubleClick(source);
  fireEvent.keyDown(summary, { key: "Home" });
  expect(source.getAttribute("aria-valuenow")).toBe("280");
  expect(summary.getAttribute("aria-valuenow")).toBe("360");
  expect(source.className).toContain("cursor-col-resize");
});

it("restores validated widths, constrains them, and ignores malformed storage", () => {
  localStorage.setItem(key, JSON.stringify({ source: 420, summary: 600 }));
  const first = render(<Panels />);
  expect(screen.getByTestId("source").style.width).toBe("420px");
  expect(screen.getByTestId("summary").style.width).toBe("600px");
  first.unmount();
  localStorage.setItem(key, '{"source":"invalid","summary":null}');
  render(<Panels />);
  expect(screen.getByTestId("source").style.width).toBe("280px");
  expect(fitPanelWidths({ source: -10, summary: 9999 }, 1024)).toEqual({ source: 240, summary: 424 });
});

it("restores cursor and selection when a drag is interrupted or unmounted", () => {
  document.body.style.userSelect = "text";
  const view = render(<Panels />);
  const source = screen.getByRole("separator", { name: "Resize Sources panel" });
  Object.defineProperty(source, "setPointerCapture", { value: vi.fn() });
  fireEvent.pointerDown(source, { button: 0, clientX: 280 });
  fireEvent(window, new Event("blur"));
  expect(document.body.style.userSelect).toBe("text");
  fireEvent.pointerDown(source, { button: 0, clientX: 280 });
  view.unmount();
  expect(document.body.style.cursor).toBe("");
  expect(document.body.style.userSelect).toBe("text");
  document.body.style.userSelect = "";
});

it("resizes with blocked storage and leaves mobile widths untouched", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  render(<Panels />);
  fireEvent.keyDown(screen.getByRole("separator", { name: "Resize Sources panel" }), { key: "ArrowRight" });
  expect(screen.getByTestId("source").style.width).toBe("300px");
  width = 390;
  fireEvent(window, new Event("resize"));
  expect(screen.getByTestId("source").style.width).toBe("300px");
});
