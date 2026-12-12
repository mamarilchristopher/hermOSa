// update-0126 (v1.14.0): running total of salary and commissions for the current cutoff. DEMO fixtures only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, gm: Person, lead: Person, ana: Person, bea: Person;
let anaE: string, beaE: string, FV: string, svc: string;
type Line = { label: string; amount: number };
const amt = (lines: Line[], start: string) => lines.find((l) => l.label.startsWith(start))?.amount;

beforeAll(async () => {
  db = await TestDb.create();
  FV = db.branches.FAIRVIEW;
  owner = await db.person("Owner", [["OWNER", null]]);
  gm = await db.person("General Manager", [["MANAGER", null]]);
  lead = await db.person("Branch Lead", [["MANAGER", "FAIRVIEW"]]);
  ana = await db.person("Ana", [["CLINICIAN", "FAIRVIEW"]]);
  bea = await db.person("Bea", [["CLINICIAN", "FAIRVIEW"]]);
  anaE = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Ana", "CMA", true, ana.appUserId, true])).id;
  beaE = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Bea", "CMA", true, bea.appUserId, true])).id;
  svc = (await db.rpc(lead, "aal1", "add_service", ["DEMO Facial"])).id;
  await db.sql(`UPDATE public.organizations SET payroll_rules = coalesce(payroll_rules, '{}'::jsonb) || '{"attendance_from": "2026-01-01"}'`);
  // update-0132: payslips only count commissions from payroll_rules.commission_from (live: 2026-12-01); these fixtures use earlier dates.
  await db.sql(`UPDATE public.organizations SET payroll_rules = coalesce(payroll_rules, '{}'::jsonb) || '{"commission_from": "2026-01-01"}'`);
  expect((await db.rpc(owner, "aal2", "save_pay_settings", [anaE, "MONTHLY", 2_600_000, 50_000, true, true, false, null])).ok).toBe(true);
}, 60_000);
afterAll(async () => db?.close());

async function shift(emp: string, d: string, off = false, leave: string | null = null) {
  await db.sql(`INSERT INTO public.shifts (organization_id, employee_id, work_date, branch_id, start_time, end_time, is_off, leave_type, state, updated_by)
    SELECT organization_id, id, $2, CASE WHEN $5 THEN NULL ELSE $3::uuid END, CASE WHEN $5 THEN NULL ELSE '10:00'::time END, CASE WHEN $5 THEN NULL ELSE '19:00'::time END,
      $5, $6, 'PUBLISHED', $4 FROM public.employees WHERE id = $1`, [emp, d, FV, gm.appUserId, off, leave]);
}
async function timeIn(emp: string, user: Person, d: string) {
  await db.sql(`INSERT INTO public.time_punches (organization_id, employee_id, user_id, branch_id, kind, punched_at, work_date)
    SELECT organization_id, id, $2, $3, 'IN', ($4 || ' 10:00')::timestamp AT TIME ZONE 'Asia/Manila', $4::date FROM public.employees WHERE id = $1`,
    [emp, user.appUserId, FV, d]);
}

describe("pay so far (update-0126)", () => {
  it("salary for paid days so far, approved commissions, and what still waits", async () => {
    for (const d of ["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04"]) await shift(anaE, d);
    await shift(anaE, "2026-10-05", true);
    await timeIn(anaE, ana, "2026-10-01");
    await timeIn(anaE, ana, "2026-10-02");
    // Oct 3: no time-in, but a service that day -> worked. Oct 4: nothing -> absent.
    const a = await db.rpc(lead, "aal1", "log_service", [FV, "2026-10-03", svc, 1_000_000, "SOLO", anaE, null, null, null]);
    expect((await db.rpc(owner, "aal2", "decide_service_log", [a.id, true, null])).ok).toBe(true);
    await db.rpc(lead, "aal1", "log_service", [FV, "2026-10-02", svc, 400_000, "SOLO", anaE, null, null, null]); // still pending

    const r = await db.rpc(ana, "aal1", "pay_so_far", [null, "2026-10-05"]);
    expect(r).toMatchObject({ ok: true, period_start: "2026-10-01", period_end: "2026-10-15", as_of: "2026-10-05", basis: "MONTHLY" });
    expect(r.attendance).toMatchObject({ worked: 3, absent: 1, scheduled: 4 });
    expect(amt(r.earnings, "Salary so far (3 paid days)")).toBe(300_000); // 26,000 / 26 = 1,000 a day
    expect(r.commission_cents).toBe(50_000);
    expect(r.commissions).toHaveLength(1);
    expect(r.total_cents).toBe(350_000);
    expect(r.pending).toMatchObject({ count: 1, cents: 20_000 });
    expect(r.cola_cents).toBe(0);
    expect(r.allowance_cents).toBe(50_000);
  });

  it("monthly pay never passes half the monthly salary", async () => {
    for (let d = 6; d <= 15; d++) { const day = `2026-10-${String(d).padStart(2, "0")}`; await shift(anaE, day); await timeIn(anaE, ana, day); }
    const r = await db.rpc(ana, "aal1", "pay_so_far", [null, "2026-10-15"]);
    expect(r.attendance.worked).toBe(13);
    expect(amt(r.earnings, "Salary so far")).toBe(1_300_000);
  });

  it("only you, the owners and the GM; nothing without a pay rate", async () => {
    expect((await db.rpc(bea, "aal1", "pay_so_far", [anaE, "2026-10-05"])).error).toBe("NOT_ALLOWED");
    expect((await db.rpc(lead, "aal1", "pay_so_far", [anaE, "2026-10-05"])).error).toBe("NOT_ALLOWED");
    expect((await db.rpc(gm, "aal1", "pay_so_far", [anaE, "2026-10-05"])).ok).toBe(true);
    expect(await db.rpc(bea, "aal1", "pay_so_far", [null, "2026-10-05"])).toMatchObject({ ok: true, no_pay: true });
  });

  it("a commission already paid on a final payslip is not counted again", async () => {
    const o = await db.rpc(gm, "aal1", "open_payroll", ["2026-10-01"]);
    expect((await db.rpc(owner, "aal2", "finalize_payroll", [o.id])).ok).toBe(true);
    const r = await db.rpc(ana, "aal1", "pay_so_far", [null, "2026-10-15"]);
    expect(r.commission_cents).toBe(0);
  });
});
