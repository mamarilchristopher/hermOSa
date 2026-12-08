import { describe, expect, it } from "vitest";
import { caseStatus, daysBetween, isClosed, sortCases } from "../../src/lib/backjobs";

describe("backjob cases", () => {
  it("knows which statuses close a case", () => {
    expect(isClosed("OPEN")).toBe(false);
    expect(isClosed("IN_PROGRESS")).toBe(false);
    for (const s of ["RESOLVED", "REFUNDED", "QUITCLAIM", "NO_RESPONSE"]) expect(isClosed(s)).toBe(true);
    expect(caseStatus("QUITCLAIM").label).toBe("Quitclaim signed");
    expect(caseStatus("nope").v).toBe("OPEN");
  });
  it("counts days open", () => {
    expect(daysBetween("2026-11-20", "2026-11-27")).toBe(7);
    expect(daysBetween("2026-11-27", "2026-11-27")).toBe(0);
    expect(daysBetween("2026-11-28", "2026-11-27")).toBe(0);
  });
  it("puts open cases first, oldest first, then the latest closed", () => {
    const c = (id: string, status: string, opened_on: string, closed_on: string | null = null) => ({ id, status, opened_on, closed_on });
    const out = sortCases([c("a", "RESOLVED", "2026-10-01", "2026-10-05"), c("b", "OPEN", "2026-11-20"), c("c", "IN_PROGRESS", "2026-11-01"), c("d", "QUITCLAIM", "2026-09-01", "2026-11-01")]);
    expect(out.map((x) => x.id)).toEqual(["c", "b", "d", "a"]);
  });
});

describe("backjob stages and return visits (update-0125)", () => {
  it("knows the new stages and keeps the old labels", async () => {
    const { STAGE_CHOICES, caseStatus, isClosed, needsRefund } = await import("../../src/lib/backjobs");
    expect(STAGE_CHOICES.map((s) => s.label)).toEqual(["New", "Asked to visit clinic", "Returned to clinic", "Referred to doctor", "Refund with quitclaim", "Resolved, client satisfied", "Client stopped responding"]);
    for (const s of ["OPEN", "ASKED_TO_VISIT", "RETURNED", "REFERRED_DOCTOR"]) expect(isClosed(s)).toBe(false);
    expect(isClosed("REFUND_QUITCLAIM")).toBe(true);
    expect(caseStatus("IN_PROGRESS").label).toBe("Returned to clinic");
    expect(needsRefund("REFUND_QUITCLAIM")).toBe(true);
    expect(needsRefund("RESOLVED")).toBe(false);
  });
  it("numbers return visits by day, then by when they were logged", async () => {
    const { numberVisits, stepsReached } = await import("../../src/lib/backjobs");
    const e = (kind: "TAGGED" | "STAGE" | "RETURN", visit_date: string | null, created_at: string, stage: string | null = null) => ({ kind, visit_date, created_at, stage });
    const ev = [e("TAGGED", null, "1"), e("RETURN", "2026-12-08", "3"), e("RETURN", "2026-12-05", "4"), e("STAGE", null, "5", "REFERRED_DOCTOR"), e("RETURN", "2026-12-08", "2")];
    expect(numberVisits(ev).map((x) => `${x.n}:${x.visit_date}:${x.created_at}`)).toEqual(["1:2026-12-05:4", "2:2026-12-08:2", "3:2026-12-08:3"]);
    expect([...stepsReached("REFERRED_DOCTOR", ev)].sort()).toEqual([0, 2, 3]);
    expect([...stepsReached("RESOLVED", [])].sort()).toEqual([0, 4]);
  });
  it("lists every employee, empty ones included, busiest first", async () => {
    const { casesByEmployee } = await import("../../src/lib/backjobs");
    const people = [{ id: "a", name: "Ana" }, { id: "b", name: "Bea" }, { id: "c", name: "Cora" }];
    const out = casesByEmployee(people, [{ staff_id: "c", status: "RESOLVED" }, { staff_id: "b", status: "OPEN" }, { staff_id: "c", status: "RETURNED" }, { staff_id: null, status: "OPEN" }]);
    expect(out.map((p) => `${p.name}:${p.cases.length}:${p.open}`)).toEqual(["Cora:2:1", "Bea:1:1", "Ana:0:0"]);
  });
});

describe("Backjob log lists CMAs only (v1.13.1)", () => {
  it("knows a CMA by position title", async () => {
    const { isCma } = await import("../../src/lib/backjobs");
    expect(["CMA", "Senior CMA", "cma"].map(isCma)).toEqual([true, true, true]);
    expect(["General Manager", "CSR", "Owner", "Branch Manager", "", null].map(isCma)).toEqual([false, false, false, false, false, false]);
  });
});
