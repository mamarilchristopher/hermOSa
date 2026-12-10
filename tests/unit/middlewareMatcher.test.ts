// The database's scheduled calls (pg_net) have no sign-in: their routes must skip the sign-in redirect (v1.15.0, v1.16.0).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const src = readFileSync(join(__dirname, "../../src/middleware.ts"), "utf8");
const pattern = /matcher:\s*\["([^"]+)"\]/.exec(src)![1];
const runs = (path: string) => new RegExp(`^${pattern}$`).test(path);

describe("middleware matcher", () => {
  it("skips the routes the database calls with the shared secret", () => {
    for (const p of ["/api/push", "/api/meta/webhook", "/api/exports/revenue", "/api/ads/windsor-sync"]) expect(runs(p)).toBe(false);
  });
  it("still guards the app's pages", () => {
    for (const p of ["/business/ads", "/me", "/api/other"]) expect(runs(p)).toBe(true);
  });
});
