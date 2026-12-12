// update-0119 (CHRIS Dec 4): a down payment (DP) entry earns no commission; the balance day earns 5% of the full price.
// All people, services and amounts are DEMO fixtures.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isDpService } from "../../src/lib/commission";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, gm: Person, staff: Person;
let ana: string, bea: string, FV: string, org: string, dp: string, hiko: string;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const lines = async (id: string) =>
  (await db.sql("SELECT role, amount_cents::int AS c FROM public.commission_lines WHERE service_log_id = $1 ORDER BY role DESC", [id])).rows;
const svc = async (name: string, price: number | null, fixed: number | null) =>
  (await db.sql(`INSERT INTO public.services (organization_id, name, price_cents, commission_cents, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [org, name, price, fixed, owner.appUserId])).rows[0].id as string;

beforeAll(async () => {
  db = await TestDb.create();
  // update-0132: payslips only count commissions from payroll_rules.commission_from (live: 2026-12-01); these fixtures use earlier dates.
  await db.sql(`UPDATE public.organizations SET payroll_rules = coalesce(payroll_rules, '{}'::jsonb) || '{"commission_from": "2026-01-01"}'`);
  FV = db.branches.FAIRVIEW;
  owner = await db.person("Owner", [["OWNER", null]]);
  gm = await db.person("General Manager", [["MANAGER", null]]);
  staff = await db.person("Fairview Staff", [["CLINICIAN", "FAIRVIEW"]]);
  ana = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Ana", "CMA", true, staff.appUserId, true])).id;
  bea = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Bea", "CMA", true, null, true])).id;
  org = (await db.sql("SELECT id FROM public.organizations LIMIT 1")).rows[0].id;
  dp = await svc("DEMO Hiko DP", null, null);
  hiko = await svc("DEMO Hiko Deluxe", 899900, 45000);
}, 60_000);
afterAll(async () => db?.close());

describe("down payments earn no commission (update-0119)", () => {
  it("the app and the database agree on which services are down payments", async () => {
    const names = ["Hiko DP", "hiko dp", "DP", "Ultra Max Hiko (DP)", "Down Payment", "Downpayment Hiko", "Hiko DP 2",
      "Hiko Deluxe", "HDP Facial", "Updo", "DPL laser", "Diode Underarms", "Jawtox"];
    for (const n of names) {
      const inDb = (await db.sql("SELECT private.is_dp_service($1) d", [n])).rows[0].d;
      expect(inDb, n).toBe(isDpService(n));
    }
    expect(isDpService("Hiko DP")).toBe(true);
    expect(isDpService("Hiko Deluxe")).toBe(false);
  });

  it("a DP entry keeps the amount (it is still a sale) but has no commission, solo or with an assistant", async () => {
    const solo = await db.rpc(staff, "aal1", "log_visit", [FV, today(), dp, 50_000, "SOLO", ana, null, null, null, "PAID", false]);
    expect(solo).toMatchObject({ ok: true });
    expect(await lines(solo.id)).toEqual([]);
    const pair = await db.rpc(staff, "aal1", "log_visit", [FV, today(), dp, 100_000, "LEAD", ana, bea, null, null, "PAID", false]);
    expect(pair).toMatchObject({ ok: true });
    expect(await lines(pair.id)).toEqual([]);
    const rows = (await db.sql("SELECT amount_paid_cents::int a, commission_type t, assistant_id, rate_bp, visit_kind k FROM public.service_logs WHERE id = ANY($1) ORDER BY amount_paid_cents", [[solo.id, pair.id]])).rows;
    expect(rows).toEqual([
      { a: 50_000, t: "NONCOMMI", assistant_id: null, rate_bp: 0, k: "PAID" },
      { a: 100_000, t: "NONCOMMI", assistant_id: null, rate_bp: 0, k: "PAID" },
    ]);
  });

  it("CHRIS's example: P500 DP, then P8,499 on the P8,999 promo: the service day earns 5% of P8,999", async () => {
    const bal = await db.rpc(staff, "aal1", "log_visit", [FV, today(), hiko, 849_900, "LEAD", ana, bea, null, null, "PAID", false]);
    expect(bal).toMatchObject({ ok: true });
    expect(await db.rpc(staff, "aal1", "set_after_dp", [bal.id, true])).toMatchObject({ ok: true, commission_cents: 44_995 });
    // P449.95 split 60/40: lead P269.97, assistant the rest P179.98.
    expect(await lines(bal.id)).toEqual([{ role: "LEAD", c: 26_997 }, { role: "ASSIST", c: 17_998 }]);
  });

  it("other services are not affected", async () => {
    const r = await db.rpc(staff, "aal1", "log_visit", [FV, today(), hiko, 899_900, "SOLO", bea, null, null, null, "PAID", false]);
    expect(await lines(r.id)).toEqual([{ role: "SOLO", c: 45_000 }]);
  });

  it("old DP commissions: counted first, removed only on request, and never once they are on a final payslip", async () => {
    // Two "old" DP entries that still carry a commission, as entries logged before this update would.
    const old = async (date: string, amount: number) => {
      const r = await db.rpc(staff, "aal1", "log_visit", [FV, date, dp, amount, "SOLO", ana, null, null, null, "PAID", true]);
      await db.sql("INSERT INTO public.commission_lines (service_log_id, employee_id, role, amount_cents) VALUES ($1, $2, 'SOLO', $3)", [r.id, ana, amount / 20]);
      expect((await db.rpc(owner, "aal2", "decide_service_log", [r.id, true, null])).ok).toBe(true);
      return r.id as string;
    };
    const paidLog = await old("2026-10-02", 60_000);
    await db.rpc(owner, "aal2", "save_pay_settings", [ana, "MONTHLY", 2_000_000, 0, false, false, false, null]);
    const run = await db.rpc(gm, "aal1", "open_payroll", ["2026-10-07"]);
    expect(await db.rpc(owner, "aal2", "finalize_payroll", [run.id])).toMatchObject({ ok: true });
    const openLog = await old(today(), 80_000);

    const count = (await db.sql("SELECT private.dp_commissions_0119(false) r")).rows[0].r;
    expect(count).toMatchObject({ applied: false, not_yet_paid: 1, pesos: 40, already_on_final_payslip_kept: 1, kept_pesos: 30 });
    expect(await lines(openLog)).toEqual([{ role: "SOLO", c: 4_000 }]); // counting changes nothing

    const done = (await db.sql("SELECT private.dp_commissions_0119(true) r")).rows[0].r;
    expect(done).toMatchObject({ applied: true, removed: 1, pesos: 40, already_on_final_payslip_kept: 1 });
    expect(await lines(openLog)).toEqual([]);
    expect(await lines(paidLog)).toEqual([{ role: "SOLO", c: 3_000 }]);
    expect((await db.sql("SELECT count(*)::int n FROM public.audit_events WHERE action = 'DP_COMMISSION_REMOVED'")).rows[0].n).toBe(1);
    // Running it again finds nothing left to remove.
    expect((await db.sql("SELECT private.dp_commissions_0119(true) r")).rows[0].r).toMatchObject({ removed: 0 });
    // Staff cannot call the clean-up themselves.
    await expect(db.as(staff, "aal1", "SELECT private.dp_commissions_0119(true)")).rejects.toThrow();
  });
});
