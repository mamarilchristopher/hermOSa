// v0.106.13 (speed): withApprovedSales was split so pages can start the Service log read alongside daily_sales_status.
// The split must give exactly the figures the old single function gave. All data is DEMO.
import { describe, expect, it } from "vitest";
import { loadApprovedTotals, mergeApprovedSales, withApprovedSales } from "../../src/lib/approvedSales";
import type { StatusDay } from "../../src/lib/homeGlance";

type Row = { id: string; branch_id: string | null; service_date: string; amount_paid_cents: number | string; state: string };
// A tiny stand-in for the Supabase client: filters and pages rows like the real query (gte/lte/neq/order/range).
function fakeClient(rows: Row[], failOnPage?: number) {
  return {
    from: () => {
      const f = { gte: "", lte: "", neq: "" };
      const q = {
        select: () => q,
        gte: (_c: string, v: string) => ((f.gte = v), q),
        lte: (_c: string, v: string) => ((f.lte = v), q),
        neq: (_c: string, v: string) => ((f.neq = v), q),
        order: () => q,
        range: async (a: number, b: number) => {
          if (failOnPage !== undefined && a / 1000 === failOnPage) return { data: null, error: { message: "DEMO failure" } };
          const hit = rows.filter((r) => r.service_date >= f.gte && r.service_date <= f.lte && r.state !== f.neq)
            .sort((x, y) => (x.id < y.id ? -1 : 1));
          return { data: hit.slice(a, b + 1), error: null };
        },
      };
      return q;
    },
  } as never;
}

const B1 = "demo-branch-1", B2 = "demo-branch-2";
const rows: Row[] = [];
for (let i = 0; i < 2300; i++) { // more than two pages of 1,000
  const d = `2026-11-${String(24 + (i % 6)).padStart(2, "0")}`;
  rows.push({ id: String(i).padStart(6, "0"), branch_id: i % 7 === 0 ? null : i % 2 ? B1 : B2, service_date: d,
    amount_paid_cents: i % 3 === 0 ? String(1000 + i) : 500 + i, state: ["APPROVED", "PENDING", "REJECTED", "APPROVED"][i % 4] });
}
const days: StatusDay[] = [];
for (const b of [B1, B2]) for (let n = 23; n <= 29; n++) days.push([b, `2026-11-${n}`, 12345, "DEMO", true, 999, null]);

describe("approved sales split (speed)", () => {
  it("load + merge gives the same rows as withApprovedSales, across several pages", async () => {
    const c = fakeClient(rows);
    const old = await withApprovedSales(c, days, "2026-11-29");
    const split = mergeApprovedSales(days, "2026-11-29", await loadApprovedTotals(c, "2026-11-29"));
    expect(split).toEqual(old);
    // days before Service log tracking started are left as they were
    expect(split.find((r) => r[1] === "2026-11-24")).toEqual([B1, "2026-11-24", 12345, "DEMO", true, 999, null]);
    // a later day gets the approved total and the pending total from the entries
    const want = rows.filter((r) => r.branch_id === B1 && r.service_date === "2026-11-27" && r.state === "APPROVED")
      .reduce((s, r) => s + Number(r.amount_paid_cents), 0);
    expect(split.find((r) => r[0] === B1 && r[1] === "2026-11-27")![5]).toBe(want);
  });
  it("a failed read keeps the RPC's figures, as before", async () => {
    const c = fakeClient(rows, 1);
    expect(await loadApprovedTotals(c, "2026-11-29")).toBeNull();
    expect(mergeApprovedSales(days, "2026-11-29", null)).toBe(days);
    expect(await withApprovedSales(c, days, "2026-11-29")).toBe(days);
  });
  it("an end date before tracking started changes nothing", async () => {
    const c = fakeClient(rows);
    expect(mergeApprovedSales(days, "2026-11-20", await loadApprovedTotals(c, "2026-11-20"))).toBe(days);
  });
});
