import { describe, expect, it } from "vitest";
import { isPreV1, preV1Suffix, v1Index, V1_FROM } from "../../src/lib/v1";
import { resolvePeriod } from "../../src/lib/insights";

describe("v1 cut-over (Dec 1, 2026)", () => {
  it("marks days and months before Dec 1 as pre-v1", () => {
    expect(V1_FROM).toBe("2026-12-01");
    expect(isPreV1("2026-11-30")).toBe(true);
    expect(isPreV1("2026-12-01")).toBe(false);
    expect(isPreV1("2026-11")).toBe(true);
    expect(isPreV1("2026-12")).toBe(false);
    expect(preV1Suffix("2026-11-01")).toBe(" (pre-v1)");
    expect(preV1Suffix("2026-12-05")).toBe("");
  });
  it("finds where v1 starts in a series", () => {
    expect(v1Index(["2026-11-29", "2026-11-30", "2026-12-01"])).toBe(2);
    expect(v1Index(["2026-12-01", "2026-12-02"])).toBe(0);
    expect(v1Index(["2026-11-01"])).toBe(-1);
  });
  it("Since v1 runs from Dec 1 to today", () => {
    const p = resolvePeriod("v1", undefined, undefined, "2026-12-20");
    expect(p).toMatchObject({ key: "v1", start: "2026-12-01", end: "2026-12-20" });
  });
});
