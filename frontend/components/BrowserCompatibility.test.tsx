import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ThemeToggle } from "./ThemeToggle";
import { PwaInstallControl } from "./PwaInstallControl";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.documentElement.classList.remove("dark"); });

it("keeps theme controls usable when private browsing blocks storage", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
  render(<ThemeToggle />);
  fireEvent.click(screen.getByRole("button", { name: "Switch to dark mode" }));
  expect(document.documentElement.classList.contains("dark")).toBe(true);
});

it("shows installation guidance without newer display-mode feature detection", () => {
  vi.stubGlobal("matchMedia", undefined);
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone OS 15 Safari");
  render(<PwaInstallControl />);
  fireEvent.click(screen.getByRole("button", { name: "Install app" }));
  expect(screen.getByRole("dialog")).toBeDefined();
  expect(screen.getByText(/Enable Open as Web App if that option is shown/)).toBeDefined();
});
