// v1.18.0 Glow Up Year: schedule from the plan's weeks, moving the rest, papers' rows, inclusions, safety checks.
import { describe, expect, it } from "vitest";
import { GLOW_PLANS } from "../../src/lib/glowUpPlans";
import { cardGroups, glowReplan, glowRows, glowSchedule, glowText, inclusions, isGlowParts, sessionLabel, weekMonth } from "../../src/lib/glowUp";
import { treatmentChecks } from "../../src/lib/glowSafety";
import { firstPlan } from "../../src/lib/promoTrack";

const withIds = (key: string) => GLOW_PLANS.find((p) => p.key === key)!.parts.map((p) => ({ ...p, service_id: `svc-${p.code}`, glow: key }));

describe("Glow Up Year", () => {
  it("every plan is checked data: sessions match weeks (free facials may have fewer), weeks inside the year", () => {
    expect(GLOW_PLANS.length).toBeGreaterThan(0);
    for (const p of GLOW_PLANS) for (const x of p.parts) {
      if (x.code === "SIG") expect(x.weeks.length, `${p.key} SIG`).toBeLessThanOrEqual(x.sessions);
      else if (x.code !== "BDAY") expect(x.weeks.length, `${p.key} ${x.code}`).toBe(x.sessions);
      expect(x.weeks.every((w) => w >= 1 && w <= 52)).toBe(true);
    }
  });

  it("the client's schedule puts each session on its week from the first visit", () => {
    const parts = withIds(GLOW_PLANS[0].key);
    const plan = glowSchedule(parts, "2027-01-04");
    expect(plan[0]).toEqual({ d: "2027-01-04", s: parts.find((p) => p.weeks.includes(1))!.service_id, n: 1 });
    expect(plan.length).toBe(parts.reduce((s, p) => s + p.weeks.length, 0));
    expect(plan.every((s) => s.d <= "2027-12-27")).toBe(true);
    // A Glow Up Year promo uses it as its first plan.
    expect(firstPlan({ id: "x", title: "t", state: "APPROVED", months: 12, price_cents: 1, pay_service_id: "pay", parts: parts.map((p) => ({ ...p, base_id: "", unit_cents: 0, commission_cents: 0 })) }, "2027-01-04")).toEqual(plan);
  });

  it("moving the rest keeps the spacing and keeps sessions already done", () => {
    const plan = [{ d: "2027-01-04", s: "a", n: 1, doneOn: "2027-01-04" }, { d: "2027-01-18", s: "b", n: 1, doneOn: null }, { d: "2027-02-01", s: "a", n: 2, doneOn: null }];
    expect(glowReplan(plan, "2027-01-25", "2027-12-31")).toEqual([{ s: "b", n: 1, d: "2027-01-25" }, { s: "a", n: 2, d: "2027-02-08" }]);
    expect(glowReplan(plan, "2027-12-25", "2027-12-31")).toEqual([{ s: "b", n: 1, d: "2027-12-25" }]);
  });

  it("rows: one per visit, month like the posters, done when every session of the visit is logged", () => {
    expect([weekMonth(1), weekMonth(4), weekMonth(5), weekMonth(52)]).toEqual([1, 1, 2, 12]);
    const parts = withIds(GLOW_PLANS[0].key);
    const blank = glowRows(parts, null);
    expect(blank[0]).toMatchObject({ no: 1, week: 1, date: null, doneOn: null });
    const first = parts.find((p) => p.weeks.includes(1))!;
    const rows = glowRows(parts, "2027-01-04", null, { [first.service_id]: ["2027-01-05"] });
    expect(rows[0]).toMatchObject({ date: "2027-01-04" });
    expect(rows[0].doneOn === "2027-01-05" || rows[0].items.length > 1).toBe(true);
  });

  it("Barbie doses read as rounds; inclusions and card boxes group them", () => {
    const body = GLOW_PLANS.find((p) => p.parts.some((x) => x.code === "BAR1"));
    if (!body) return;
    const parts = withIds(body.key);
    expect(sessionLabel(parts.find((p) => p.code === "BAR2")!, 2)).toBe("Barbie Arms round 2, dose 2 of 3");
    expect(inclusions(parts)[0]).toMatch(/^2 Barbie Arms rounds \(3 doses each\)$/);
    expect(cardGroups(parts)[0].boxes).toEqual(["R1·D1", "R1·D2", "R1·D3", "R2·D1", "R2·D2", "R2·D3"]);
    expect(treatmentChecks(parts).map((c) => c.title)).toContain("Barbie Arms, Barbie Shoulder and Mesolipo");
    expect(treatmentChecks(parts).map((c) => c.title)).not.toContain("HIFU Face & Neck");
  });

  it("copy text lists the plan and every visit", () => {
    const parts = withIds(GLOW_PLANS[0].key);
    expect(isGlowParts(parts)).toBe(true);
    const t = glowText({ title: "Glow Up Year: Test", client: "DEMO Client", start: "2027-01-04", ends: "2028-01-03", parts });
    expect(t).toContain("YOUR PLAN INCLUDES");
    expect(t).toContain("1. Mon, Jan 4, 2027");
  });
});

describe("free Signature Facials beyond the schedule (CHRIS Dec 12 11:45 PM)", () => {
  it("promises 4 / 6 / 12 by price; extras that don't fit are any time and shareable", async () => {
    const { GLOW_PLANS } = await import("../../src/lib/glowUpPlans");
    const { anyTime, glowSchedule } = await import("../../src/lib/glowUp");
    for (const p of GLOW_PLANS) {
      const sig = p.parts.find((x) => x.code === "SIG")!;
      expect(sig.sessions).toBe({ 3999000: 4, 4999000: 6, 5999000: 12 }[p.price]);
      expect(sig.weeks.length).toBeLessThanOrEqual(sig.sessions);
    }
    const a = GLOW_PLANS.find((p) => p.key === "A-59990")!;
    const parts = a.parts.map((x, i) => ({ ...x, service_id: `s${i}` }));
    const extra = a.parts.find((x) => x.code === "SIG")!;
    expect(anyTime(parts).find((t) => /Signature/.test(t))).toBe(`${extra.sessions - extra.weeks.length} more × FREE Signature Facial (you can share these with family and friends)`);
    expect(anyTime(parts)).toContain("Birthday Glass Skin Hydrafacial");
    expect(glowSchedule(parts, "2027-01-04").filter((s) => s.s === `s${a.parts.indexOf(extra)}`)).toHaveLength(extra.weeks.length);
  });
});
