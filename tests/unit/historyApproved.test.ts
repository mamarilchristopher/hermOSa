import { describe, expect, it } from "vitest";
import { mergeApprovedDays } from "../../src/lib/approvedSales";

describe("Sales history counts approved Service log totals from Nov 25 (v1.12.1)", () => {
  const totals = { approved: new Map([["b1|2026-12-01", 5000000], ["b2|2026-12-02", 120000], ["b1|2026-11-20", 999]]), pending: new Map() };
  it("adds approved days, lets them win over an import, and keeps older imports", () => {
    const days: [string, string, number][] = [["b1", "2026-11-20", 700000], ["b1", "2026-12-01", 100], ["b2", "2026-12-03", 300000]];
    expect(mergeApprovedDays(days, "2026-11-01", "2026-12-07", totals)).toEqual([
      ["b1", "2026-11-20", 700000], ["b1", "2026-12-01", 5000000], ["b2", "2026-12-02", 120000], ["b2", "2026-12-03", 300000],
    ]);
  });
  it("stays inside the dates asked for and keeps the imports when the Service log read failed", () => {
    expect(mergeApprovedDays([], "2026-12-02", "2026-12-07", totals)).toEqual([["b2", "2026-12-02", 120000]]);
    const days: [string, string, number][] = [["b1", "2026-12-01", 100]];
    expect(mergeApprovedDays(days, "2026-12-01", "2026-12-07", null)).toBe(days);
  });
});
