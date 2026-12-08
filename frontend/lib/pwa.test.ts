import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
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
    expect(worker).not.toMatch(/SAFE_SHELL\s*=\s*\[[^\]]*\/api\//s);
  });
});
