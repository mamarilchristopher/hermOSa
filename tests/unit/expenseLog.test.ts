import { describe, expect, it } from "vitest";
import type { Category } from "../../src/lib/expenses";
import { addDays, autoRows, buildLog, manilaDay, weekStart, type LogExpense } from "../../src/lib/expenseLog";

const B = [{ id: "qc", code: "QC_MAIN", name: "QC Main" }, { id: "fv", code: "FAIRVIEW", name: "Fairview" }];
const cat = (id: string, kind: Category["kind"], auto: Category["auto_source"] = null): Category =>
  ({ id, name: id, grp: "X", kind, auto_source: auto, budget_cents: null, sort: 1, active: true });
const cats = [cat("pay", "AUTO", "PAYROLL"), cat("ads", "AUTO", "META_ADS"), cat("rent", "MONTHLY"), cat("supplies", "ONE_OFF")];
let n = 0;
const e = (o: Partial<LogExpense> & { spent_on: string; created_at: string; amount_cents: number }): LogExpense =>
  ({ id: `x${n++}`, branch_id: "qc", category_id: "supplies", description: "DEMO item", payee: null, paid_via: "CASH", receipt_paths: [], created_by: "u1", ...o });
const names = new Map([["u1", "DEMO Geraldine"]]);
const today = "2026-12-02";

describe("expense log dates", () => {
  it("reads saved times in Manila", () => {
    expect(manilaDay("2026-12-01T16:30:00Z")).toBe("2026-12-02"); // 12:30 AM Dec 2 in Manila
    expect(manilaDay("2026-12-01T15:59:00Z")).toBe("2026-12-01");
  });
  it("weeks start on Monday", () => {
    expect(weekStart("2026-12-02")).toBe("2026-11-30"); // Wednesday → Monday
    expect(weekStart("2026-11-30")).toBe("2026-11-30");
    expect(weekStart("2026-12-06")).toBe("2026-11-30"); // Sunday
    expect(addDays("2026-12-01", -1)).toBe("2026-11-30");
  });
});

describe("expense log", () => {
  const all = [
    e({ spent_on: "2026-11-05", created_at: "2026-11-05T02:00:00Z", amount_cents: 100000, category_id: "rent" }),
    e({ spent_on: "2026-11-30", created_at: "2026-12-01T02:00:00Z", amount_cents: 4700, branch_id: null }), // spent Nov 30, entered Dec 1
    e({ spent_on: "2026-12-02", created_at: "2026-12-02T01:00:00Z", amount_cents: 450, branch_id: "fv" }),
    e({ spent_on: "2026-12-02", created_at: "2026-12-02T02:41:00Z", amount_cents: 36000 }),
  ];
  const auto = autoRows({ today, scope: null, cats, branches: B,
    payroll: [{ run: "r1", start: "2026-11-16", end: "2026-11-30", branch_id: "qc", gross_cents: 20000, people: 2 }, { run: "r1", start: "2026-11-16", end: "2026-11-30", branch_id: "fv", gross_cents: 10000, people: 1 }],
    ads: [{ d: "2026-12-01", branch: "QC_MAIN", cents: 1000 }, { d: "2026-12-01", branch: "FAIRVIEW", cents: 500 }] });

  it("adds every branch into one automatic row per payroll cutoff and per ad day", () => {
    expect(auto).toHaveLength(2);
    const pay = auto.find((r) => r.auto === "PAYROLL")!;
    expect(pay).toMatchObject({ day: "2026-11-30", cents: 30000, branch: "All branches", text: "Salaries, Nov 16–30 cutoff" });
    expect(auto.find((r) => r.auto === "META_ADS")).toMatchObject({ day: "2026-12-01", cents: 1680 }); // 1,500 + 12% VAT
  });

  it("groups by day entered with day totals and a running total", () => {
    const log = buildLog({ by: "recorded", today, from: "2026-11-19", scope: null, branches: B, cats, all, recent: all.slice(1), auto, names });
    const total = 100000 + 4700 + 450 + 36000 + 30000 + 1680;
    expect(log.total).toBe(total);
    expect(log.days.map((d) => d.day)).toEqual(["2026-12-02", "2026-12-01", "2026-11-30"]);
    expect(log.days[0].rows.map((r) => r.cents)).toEqual([36000, 450]); // latest entered first
    expect(log.days[0].rows[0]).toMatchObject({ soFar: total, by: "DEMO Geraldine", via: "Cash", branch: "QC Main" });
    expect(log.days[0].rows[1].soFar).toBe(total - 36000);
    expect(log.days[1].rows.map((r) => r.text)).toEqual(["Meta ad spend*", "DEMO item"]); // the Internet bill entered Dec 1
    expect(log.days[1].cents).toBe(1680 + 4700);
    expect(log.today).toBe(36450);
    expect(log.todayCount).toBe(2);
    expect(log.week).toBe(total - 100000); // since Mon Nov 30
    expect(log.month).toBe(36450 + 4700 + 1680);
    expect(log.older).toEqual({ days: 1, cents: 100000 });
    // The last row shown leaves exactly the older days.
    const last = log.days.at(-1)!.rows.at(-1)!;
    expect(last.soFar - last.cents).toBe(100000);
    expect(log.since).toBe("2026-11-05");
    expect(log.entries).toBe(4);
  });

  it("groups by day of expense", () => {
    const log = buildLog({ by: "spent", today, from: "2026-11-19", scope: null, branches: B, cats, all, recent: all.slice(1), auto, names });
    expect(log.days.map((d) => d.day)).toEqual(["2026-12-02", "2026-12-01", "2026-11-30"]);
    expect(log.days[2].rows.map((r) => r.cents).sort((a, b) => a - b)).toEqual([4700, 30000]);
    expect(log.month).toBe(36450 + 1680);
    expect(log.total).toBe(100000 + 4700 + 450 + 36000 + 30000 + 1680); // same all-time total either way
  });

  it("a branch tab shows only that branch's own entries and its part of the automatic rows", () => {
    const fvAuto = autoRows({ today, scope: "fv", cats, branches: B,
      payroll: [{ run: "r1", start: "2026-11-16", end: "2026-11-30", branch_id: "fv", gross_cents: 10000, people: 1 }, { run: "r1", start: "2026-11-16", end: "2026-11-30", branch_id: "qc", gross_cents: 20000, people: 2 }],
      ads: [{ d: "2026-12-01", branch: "FAIRVIEW", cents: 500 }, { d: "2026-12-01", branch: "QC_MAIN", cents: 1000 }] });
    const log = buildLog({ by: "recorded", today, from: "2026-11-19", scope: "fv", branches: B, cats, all, recent: all, auto: fvAuto, names });
    expect(log.total).toBe(450 + 10000 + 560);
    expect(log.days.flatMap((d) => d.rows.map((r) => r.branch))).toEqual(["Fairview", "Fairview", "Fairview"]);
    const company = buildLog({ by: "recorded", today, from: "2026-11-19", scope: "company", branches: B, cats, all, recent: all, auto: [], names });
    expect(company.total).toBe(4700);
  });

  it("nothing after today and an empty list", () => {
    const later = autoRows({ today, scope: null, cats, branches: B, payroll: [{ run: "r2", start: "2026-12-01", end: "2026-12-15", branch_id: "qc", gross_cents: 1, people: 1 }], ads: [] });
    expect(later).toHaveLength(0);
    const empty = buildLog({ by: "recorded", today, from: "2026-11-19", scope: null, branches: B, cats, all: [], recent: [], auto: [], names });
    expect(empty).toMatchObject({ total: 0, days: [], since: null, older: { days: 0, cents: 0 } });
  });
});
