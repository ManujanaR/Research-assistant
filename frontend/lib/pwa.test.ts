import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { runInNewContext } from "node:vm";
import manifest from "@/app/manifest";

describe("PWA configuration", () => {
  it("declares standalone install icons", () => {
    const value = manifest();
    expect(value.display).toBe("standalone");
    expect(value.icons).toEqual(expect.arrayContaining([
      expect.objectContaining({ sizes: "192x192" }),
      expect.objectContaining({ sizes: "512x512", purpose: "maskable" }),
    ]));
  });

  it("keeps private API traffic out of the service-worker cache", () => {
    const worker = readFileSync(join(process.cwd(), "public", "sw.js"), "utf8");
    expect(worker).toContain('url.pathname.startsWith("/api/")');
    expect(worker).toContain('caches.match("/offline")');
    expect(worker).not.toMatch(/SAFE_SHELL\s*=\s*\[[^\]]*\/api\//);
  });
});

it("loads scripts from the network when older devices cannot access cache storage", async () => {
  const worker = readFileSync(join(process.cwd(), "public", "sw.js"), "utf8");
  const listeners: Record<string, (event: unknown) => void> = {};
  const response = { ok: true, clone: () => ({}) };
  const fetch = vi.fn().mockResolvedValue(response);
  runInNewContext(worker, {
    self: { location: { origin: "https://example.org" }, addEventListener: (name: string, callback: (event: unknown) => void) => { listeners[name] = callback; } },
    caches: { match: vi.fn().mockRejectedValue(new Error("blocked")), open: vi.fn().mockRejectedValue(new Error("quota")) },
    fetch, URL,
  });
  let result: Promise<unknown> | undefined;
  const request = { method: "GET", url: "https://example.org/_next/static/app.js", destination: "script" };
  listeners.fetch({ request, respondWith: (value: Promise<unknown>) => { result = value; } });
  await expect(result).resolves.toBe(response);
  expect(fetch).toHaveBeenCalledWith(request);
});
