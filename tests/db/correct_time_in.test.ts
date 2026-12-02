// update-0109: owners and the GM correct a recorded time-in; the Late NTE and draft payslips follow. All people are DEMO fixtures.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, gm: Person, lead: Person, ana: Person, bea: Person;
let anaE: string, beaE: string, gmE: string, FV: string;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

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
  gmE = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO GM", "General Manager", true, gm.appUserId, true])).id;
  await db.sql("UPDATE public.organizations SET late_grace_minutes = 15");
  await db.sql(`UPDATE public.organizations SET payroll_rules = coalesce(payroll_rules, '{}'::jsonb) || '{"attendance_from": "2026-01-01"}'`);
}, 60_000);
afterAll(async () => db?.close());

async function shift(emp: string, d: string) {
  await db.sql(`INSERT INTO public.shifts (organization_id, employee_id, work_date, branch_id, start_time, end_time, is_off, state, updated_by)
    SELECT organization_id, id, $2, $3, '10:00', '19:00', false, 'PUBLISHED', $4 FROM public.employees WHERE id = $1
    ON CONFLICT (employee_id, work_date) DO NOTHING`, [emp, d, FV, gm.appUserId]);
}
async function punch(emp: string, user: Person, d: string, hhmm: string, kind = "IN") {
  await db.sql(`INSERT INTO public.time_punches (organization_id, employee_id, user_id, branch_id, kind, punched_at, work_date)
    SELECT organization_id, id, $2, $3, $6, ($4 || ' ' || $5)::timestamp AT TIME ZONE 'Asia/Manila', $4::date FROM public.employees WHERE id = $1`,
    [emp, user.appUserId, FV, d, hhmm, kind]);
}
const nte = async (emp: string, d: string) => (await db.sql("SELECT * FROM public.late_ntes WHERE employee_id = $1 AND work_date = $2", [emp, d])).rows[0];
const firstIn = async (emp: string, d: string) => (await db.sql(
  "SELECT *, to_char(punched_at AT TIME ZONE 'Asia/Manila', 'HH24:MI') hm FROM public.time_punches WHERE employee_id = $1 AND work_date = $2 AND kind = 'IN' ORDER BY punched_at LIMIT 1", [emp, d])).rows[0];

describe("correct a time-in", () => {
  it("only owners and the GM, never their own, and a reason is required", async () => {
    const d = addDays(today(), -1);
    await shift(anaE, d); await punch(anaE, ana, d, "10:51");
    expect((await db.rpc(lead, "aal1", "correct_time_in", [anaE, d, "10:05", "System error"])).ok).toBe(false);
    expect((await db.rpc(ana, "aal1", "correct_time_in", [anaE, d, "10:05", "System error"])).ok).toBe(false);
    expect(await db.rpc(gm, "aal1", "correct_time_in", [anaE, d, "10:05", " "])).toMatchObject({ ok: false, error: "REASON_REQUIRED" });
    expect(await db.rpc(gm, "aal1", "correct_time_in", [gmE, d, "10:05", "System error"])).toMatchObject({ ok: false, error: "OWN_TIME" });
    expect(await db.rpc(gm, "aal1", "correct_time_in", [anaE, addDays(today(), 1), "10:05", "System error"])).toMatchObject({ ok: false, error: "FUTURE_TIME" });
    expect((await firstIn(anaE, d)).hm).toBe("10:51");
  });

  it("10:51 -> 10:05 cancels the Late NTE, keeps the original, notifies, and payroll stops counting it", async () => {
    const d = addDays(today(), -1);
    await db.rpc(owner, "aal2", "save_pay_settings", [anaE, "MONTHLY", 2_000_000, 0, true, true, true, null]);
    const run = (await db.rpc(gm, "aal1", "open_payroll", [d])).id;
    const lateMin = async () => (await db.sql("SELECT attendance->>'late_min' m FROM public.payslips WHERE run_id = $1 AND employee_id = $2", [run, anaE])).rows[0]?.m;
    expect(Number(await lateMin())).toBe(36);
    expect((await nte(anaE, d)).late_minutes).toBe(51);

    const r = await db.rpc(gm, "aal1", "correct_time_in", [anaE, d, "10:05", "System error: biometric shows 10:05"]);
    expect(r).toMatchObject({ ok: true, nte: "CANCELLED", late_minutes: 0, was: "10:51 AM", now: "10:05 AM" });
    const p = await firstIn(anaE, d);
    expect(p.hm).toBe("10:05");
    expect(p.original_punched_at).not.toBeNull();
    expect(p.correction_reason).toBe("System error: biometric shows 10:05");
    const n = await nte(anaE, d);
    expect(n.state).toBe("VOID");
    expect(n.void_reason).toBe("Time-in corrected to 10:05 AM (was 10:51 AM): System error: biometric shows 10:05");
    expect(n.corrected_from).not.toBeNull();
    expect(Number(await lateMin())).toBe(0);
    expect((await db.sql("SELECT count(*)::int c FROM public.time_corrections WHERE employee_id = $1", [anaE])).rows[0].c).toBe(1);
    expect((await db.sql("SELECT count(*)::int c FROM public.notifications WHERE user_id = $1 AND kind = 'TIME_CORRECTED'", [ana.appUserId])).rows[0].c).toBe(1);
    expect(await db.auditCount("TIME_IN_CORRECTED")).toBe(1);
    // she sees her own correction; another staff member doesn't
    expect((await db.as(ana, "aal1", "SELECT * FROM public.time_corrections")).rows).toHaveLength(1);
    expect((await db.as(bea, "aal1", "SELECT * FROM public.time_corrections")).rows).toHaveLength(0);
    // correcting again keeps the very first original time
    await db.rpc(owner, "aal2", "correct_time_in", [anaE, d, "10:03", "Typo"]);
    expect((await firstIn(anaE, d)).original_punched_at).toEqual(p.original_punched_at);
  });

  it("still late after the correction: the NTE's minutes are updated, not cancelled", async () => {
    const d = addDays(today(), -2);
    await shift(beaE, d); await punch(beaE, bea, d, "11:00");
    expect((await nte(beaE, d)).late_minutes).toBe(60);
    expect(await db.rpc(gm, "aal1", "correct_time_in", [beaE, d, "10:30", "Clock was slow"])).toMatchObject({ ok: true, nte: "UPDATED", late_minutes: 30 });
    expect(await nte(beaE, d)).toMatchObject({ state: "OPEN", late_minutes: 30 });
  });

  it("forgot to tap Time In: a time-in is added (late makes an NTE), and it can't be after time out", async () => {
    const d = addDays(today(), -3);
    await shift(beaE, d);
    expect(await db.rpc(owner, "aal2", "correct_time_in", [beaE, d, "10:40", "Forgot to time in, CCTV 10:40"])).toMatchObject({ ok: true, nte: "CREATED", was: "no time-in" });
    expect((await firstIn(beaE, d)).hm).toBe("10:40");
    const made = await nte(beaE, d);
    expect(made).toMatchObject({ late_minutes: 40, state: "OPEN", ir_id: null }); // fresh deadline: no instant automatic IR
    expect(made.respond_by === null || made.respond_by >= new Date(`${today()}T00:00:00`)).toBe(true);
    await punch(beaE, bea, d, "19:00", "OUT");
    expect(await db.rpc(owner, "aal2", "correct_time_in", [beaE, d, "19:30", "Wrong"])).toMatchObject({ ok: false, error: "AFTER_TIME_OUT" });
    const d2 = addDays(today(), -4);
    await shift(anaE, d2);
    expect(await db.rpc(owner, "aal2", "correct_time_in", [anaE, d2, "09:58", "Forgot to time in"])).toMatchObject({ ok: true, nte: null });
    expect(await nte(anaE, d2)).toBeUndefined();
  });

  it("an NTE already in an IR is left alone, but the time and payroll still change", async () => {
    const d = addDays(today(), -5);
    await shift(anaE, d); await punch(anaE, ana, d, "10:45");
    const ir = await db.sql(`INSERT INTO public.incident_reports (organization_id, ir_no, employee_id, branch_id, period_start, period_end, late_minutes, late_days, limit_minutes, details, state, basis)
      SELECT organization_id, 9001, id, branch_id, $2, $2, 45, 1, 60, '[]', 'ISSUED', 'LATE_NTE' FROM public.employees WHERE id = $1 RETURNING id`, [anaE, d]);
    await db.sql("UPDATE public.late_ntes SET ir_id = $1 WHERE employee_id = $2 AND work_date = $3", [ir.rows[0].id, anaE, d]);
    expect(await db.rpc(gm, "aal1", "correct_time_in", [anaE, d, "10:05", "System error"])).toMatchObject({ ok: true, nte: "IN_IR" });
    expect((await nte(anaE, d)).state).not.toBe("VOID");
    expect((await firstIn(anaE, d)).hm).toBe("10:05");
  });
});

describe("On Duty respects cancelled NTEs", () => {
  it("Doesn't count on today's Late NTE clears the late minutes on the board; a correction is flagged", async () => {
    const d = today();
    await shift(anaE, d); await shift(beaE, d);
    const now = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Manila", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
    if (now < "10:52") return; // the board only has late time-ins after 10:51 Manila time
    await punch(anaE, ana, d, "10:51"); await punch(beaE, bea, d, "10:51");
    const row = (l: { employee_id: string }[], e: string) => l.find((x) => x.employee_id === e) as Record<string, unknown>;
    expect(row(await db.rpc(gm, "aal1", "on_duty", [d]), anaE)).toMatchObject({ late_min: 36, corrected: false });
    const n = await nte(anaE, d);
    expect((await db.rpc(gm, "aal1", "void_nte", [n.id, "System error"])).ok).toBe(true);
    const duty = await db.rpc(gm, "aal1", "on_duty", [d]);
    expect(row(duty, anaE).late_min).toBeNull();
    expect(row(duty, beaE).late_min).toBe(36);
    await db.rpc(gm, "aal1", "correct_time_in", [beaE, d, "10:05", "System error"]);
    const fixed = row(await db.rpc(gm, "aal1", "on_duty", [d]), beaE);
    expect(fixed.corrected).toBe(true);
    expect(fixed.late_min).toBeFalsy();
  });
});
