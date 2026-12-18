// update-0136 (v1.21.0): cash advances (ask, approve, hand over, confirm, deduct, skip) and the SSS loan note. DEMO fixtures only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, gm: Person, ana: Person, bea: Person;
let anaE: string, beaE: string, FV: string;
let ca: string, first: string, second: string, givenOn: string;
type Line = { label: string; amount: number; cash_advance?: string; balance_after?: number };

beforeAll(async () => {
  db = await TestDb.create();
  FV = db.branches.FAIRVIEW;
  owner = await db.person("Owner", [["OWNER", null]]);
  gm = await db.person("General Manager", [["MANAGER", null]]);
  ana = await db.person("Ana", [["CLINICIAN", "FAIRVIEW"]]);
  bea = await db.person("Bea", [["CLINICIAN", "FAIRVIEW"]]);
  anaE = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Ana", "CMA", true, ana.appUserId, true])).id;
  beaE = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Bea", "CMA", true, bea.appUserId, true])).id;
  await db.sql(`UPDATE public.organizations SET payroll_rules = coalesce(payroll_rules, '{}'::jsonb) || '{"attendance_from": "2026-01-01"}'`);
  // ₱26,000 a month, no government shares or tax, so the deductions are only the cash advance.
  expect((await db.rpc(owner, "aal2", "save_pay_settings", [anaE, "MONTHLY", 2_600_000, 0, false, false, false, null])).ok).toBe(true);
  expect((await db.rpc(owner, "aal2", "save_pay_settings", [beaE, "MONTHLY", 2_000_000, 0, false, false, false, null])).ok).toBe(true);
  const { rows } = await db.sql(`SELECT ((now() AT TIME ZONE 'Asia/Manila')::date - 50)::text AS g`);
  givenOn = rows[0].g;
}, 60_000);
afterAll(async () => db?.close());

const notices = async (who: Person, kind: string) =>
  Number((await db.sql("SELECT count(*) FROM public.notifications WHERE user_id = $1 AND kind = $2", [who.appUserId, kind])).rows[0].count);
const caRow = async (id: string) => (await db.sql("SELECT *, private.ca_balance(id) AS bal FROM public.cash_advances WHERE id = $1", [id])).rows[0];
const slip = async (run: string, emp: string) => (await db.sql("SELECT * FROM public.payslips WHERE run_id = $1 AND employee_id = $2", [run, emp])).rows[0];
const caLine = (lines: Line[]) => lines.find((l) => l.cash_advance);

describe("cash advances (update-0136)", () => {
  it("staff ask; over 1 month basic is allowed but flagged; owners and the GM are told", async () => {
    const bad = await db.rpc(ana, "aal1", "request_cash_advance", [3_000_000, "DEMO school fees", "BOTH", 4_000_000]);
    expect(bad).toMatchObject({ ok: false, error: "CA_PER_CUTOFF" });
    const r = await db.rpc(ana, "aal1", "request_cash_advance", [3_000_000, "DEMO school fees", "BOTH", 500_000]);
    expect(r).toMatchObject({ ok: true, over_limit: true });
    ca = r.id;
    expect(await notices(owner, "CA_REQUESTED")).toBe(1);
    expect(await notices(gm, "CA_REQUESTED")).toBe(1);
    expect(await notices(ana, "CA_REQUESTED")).toBe(0);
    expect((await db.rpc(ana, "aal1", "request_cash_advance", [100_000, "DEMO again", "FIRST", 50_000])).error).toBe("CA_ALREADY_ASKED");
    expect((await caRow(ca)).limit_cents).toBe("2600000");
  });

  it("only owners and the GM decide, never their own; the answer goes back to the person", async () => {
    expect((await db.rpc(bea, "aal1", "decide_cash_advance", [ca, true, null, null, null, null])).ok).toBe(false);
    expect((await db.rpc(gm, "aal1", "decide_cash_advance", [ca, false, null, null, null, ""])).error).toBe("NOTE_REQUIRED");
    const ok = await db.rpc(gm, "aal1", "decide_cash_advance", [ca, true, 2_000_000, 500_000, "BOTH", "DEMO ok"]);
    expect(ok.ok).toBe(true);
    expect((await caRow(ca)).state).toBe("APPROVED");
    expect(await notices(ana, "CA_APPROVED")).toBe(1);
  });

  it("approval is not the money: hand-over is recorded, the person confirms or disputes", async () => {
    expect((await db.rpc(ana, "aal1", "confirm_cash_advance", [ca, true, null])).error).toBe("ALREADY_DECIDED");
    const g = await db.rpc(gm, "aal1", "give_cash_advance", [ca, 2_000_000, givenOn, "CASH", null, null]);
    expect(g.ok).toBe(true);
    first = g.start_period;
    expect(first > givenOn).toBe(true);
    expect(await notices(ana, "CA_GIVEN")).toBe(1);
    // Someone else can't confirm it.
    expect((await db.rpc(bea, "aal1", "confirm_cash_advance", [ca, true, null])).error).toBe("NOT_FOUND");
    expect((await db.rpc(ana, "aal1", "confirm_cash_advance", [ca, false, ""])).error).toBe("NOTE_REQUIRED");
    expect((await db.rpc(ana, "aal1", "confirm_cash_advance", [ca, false, "DEMO I got 18,000"])).ok).toBe(true);
    expect((await caRow(ca)).state).toBe("DISPUTED");
    expect(await notices(gm, "CA_DISPUTED")).toBe(1);
    expect((await db.rpc(gm, "aal1", "give_cash_advance", [ca, 1_800_000, givenOn, "CASH", "DEMO counted again", null])).ok).toBe(true);
    expect((await db.rpc(ana, "aal1", "confirm_cash_advance", [ca, true, null])).ok).toBe(true);
    const row = await caRow(ca);
    expect(row.state).toBe("ACTIVE");
    expect(Number(row.bal)).toBe(1_800_000);
  });

  it("RLS: the person and management see it, coworkers don't", async () => {
    expect((await db.as(ana, "aal1", "SELECT id FROM public.cash_advances")).rows).toHaveLength(1);
    expect((await db.as(bea, "aal1", "SELECT id FROM public.cash_advances")).rows).toHaveLength(0);
    expect((await db.as(gm, "aal1", "SELECT id FROM public.cash_advances")).rows).toHaveLength(1);
  });

  it("payslip deducts the set amount with the balance; finalizing saves the payment", async () => {
    const o = await db.rpc(gm, "aal1", "open_payroll", [first]);
    const s = await slip(o.id, anaE);
    const l = caLine(s.deductions)!;
    expect(l.amount).toBe(500_000);
    expect(l.balance_after).toBe(1_300_000);
    expect(l.label).toContain("Cash advance (");
    expect(s.notes).toEqual([expect.objectContaining({ kind: "CA", deducted: 500_000, balance: 1_300_000, skipped: false })]);
    expect(Number(s.net_cents)).toBe(1_300_000 - 500_000);
    expect((await db.rpc(gm, "aal1", "finalize_payroll", [o.id])).ok).toBe(true);
    expect(Number((await caRow(ca)).bal)).toBe(1_300_000);
  });

  it("management can skip a cutoff: no deduction, note on the payslip, balance unchanged", async () => {
    const { rows } = await db.sql(`SELECT ((private.cutoff_of($1::date)).c_end + 1)::text AS n`, [first]);
    second = rows[0].n;
    expect((await db.rpc(gm, "aal1", "skip_ca_cutoff", [anaE, second, "DEMO asked in person"])).ok).toBe(true);
    const o = await db.rpc(gm, "aal1", "open_payroll", [second]);
    const s = await slip(o.id, anaE);
    expect(caLine(s.deductions)).toBeUndefined();
    expect(s.notes).toEqual([expect.objectContaining({ kind: "CA", deducted: 0, balance: 1_300_000, skipped: true })]);
    // Taking the skip back puts the deduction on the draft again.
    const skip = (await db.sql("SELECT id FROM public.cash_advance_skips WHERE employee_id = $1 AND period_start = $2", [anaE, second])).rows[0].id;
    expect((await db.rpc(gm, "aal1", "cancel_cash_advance", [skip])).ok).toBe(true);
    expect(caLine((await slip(o.id, anaE)).deductions)?.amount).toBe(500_000);
  });

  it("only the chosen paydays deduct (15th only)", async () => {
    expect((await db.rpc(gm, "aal1", "set_cash_advance_terms", [ca, 600_000, extractDay(second) === 1 ? "SECOND" : "FIRST", null])).ok).toBe(true);
    const run = (await db.sql("SELECT id FROM public.payroll_runs WHERE period_start = $1", [second])).rows[0].id;
    expect(caLine((await slip(run, anaE)).deductions)).toBeUndefined();
    expect((await db.rpc(gm, "aal1", "set_cash_advance_terms", [ca, 600_000, "BOTH", null])).ok).toBe(true);
    expect(caLine((await slip(run, anaE)).deductions)?.amount).toBe(600_000);
    expect(await notices(ana, "CA_TERMS")).toBe(2);
  });

  it("a cash advance never takes net pay below zero; the rest carries over", async () => {
    expect((await db.rpc(gm, "aal1", "set_cash_advance_terms", [ca, 1_300_000, "BOTH", null])).ok).toBe(true);
    const run = (await db.sql("SELECT id FROM public.payroll_runs WHERE period_start = $1", [second])).rows[0].id;
    await db.rpc(gm, "aal1", "add_payslip_adjustment", [run, anaE, "DEDUCTION", "DEMO other deduction", 1_000_000, true]);
    const s = await slip(run, anaE);
    expect(caLine(s.deductions)?.amount).toBe(300_000);
    expect(Number(s.net_cents)).toBe(0);
    expect(s.notes[0]).toMatchObject({ short: true, balance: 1_000_000 });
  });

  it("cash paid back counts; at zero the cash advance closes", async () => {
    expect((await db.rpc(gm, "aal1", "record_cash_advance_payment", [ca, 9_999_999, givenOn, null])).error).toBe("CA_OVER_BALANCE");
    expect((await db.rpc(gm, "aal1", "record_cash_advance_payment", [ca, 1_300_000, givenOn, "DEMO paid in cash"])).ok).toBe(true);
    expect((await caRow(ca)).state).toBe("PAID");
    const run = (await db.sql("SELECT id FROM public.payroll_runs WHERE period_start = $1", [second])).rows[0].id;
    expect(caLine((await slip(run, anaE)).deductions)).toBeUndefined();
  });

  it("staff ask to skip this cutoff; management decides; the person is told", async () => {
    expect((await db.rpc(ana, "aal1", "request_ca_skip", [todayCutoff(), "DEMO"])).error).toBe("CA_NOTHING_TO_SKIP");
    // Bea: a cash advance from before the app, ₱10,000 with ₱7,000 already paid.
    await db.sql(`INSERT INTO public.cash_advances (organization_id, employee_id, state, requested_cents, approved_cents, given_cents, given_on,
      per_cutoff_cents, deduct_on, start_period, paid_before_cents, legacy, confirmed_at)
      SELECT organization_id, id, 'ACTIVE', 1000000, 1000000, 1000000, '2026-09-11', 200000, 'BOTH', $2::date, 700000, true, now()
      FROM public.employees WHERE id = $1`, [beaE, todayCutoff()]);
    const r = await db.rpc(bea, "aal1", "request_ca_skip", [todayCutoff(), "DEMO hospital bills"]);
    expect(r.ok).toBe(true);
    expect((await db.rpc(bea, "aal1", "request_ca_skip", [todayCutoff(), "DEMO again"])).error).toBe("CA_SKIP_ASKED");
    expect(await notices(gm, "CA_SKIP_REQUESTED")).toBe(1);
    expect((await db.rpc(bea, "aal1", "decide_ca_skip", [r.id, true, null])).ok).toBe(false);
    expect((await db.rpc(gm, "aal1", "decide_ca_skip", [r.id, true, null])).ok).toBe(true);
    expect(await notices(bea, "CA_SKIP_DECIDED")).toBe(1);
    const o = await db.rpc(gm, "aal1", "open_payroll", [todayCutoff()]);
    const s = await slip(o.id, beaE);
    expect(caLine(s.deductions)).toBeUndefined();
    expect(s.notes).toEqual([expect.objectContaining({ kind: "CA", skipped: true, balance: 300_000 })]);
  });

  it("SSS loan: not deducted, a note on the payslips of its payday only", async () => {
    expect((await db.rpc(ana, "aal1", "save_sss_loan", [beaE, 917_308, "FIRST", null])).ok).toBe(false);
    expect((await db.rpc(gm, "aal1", "save_sss_loan", [beaE, 917_308, "FIRST", "DEMO"])).ok).toBe(true);
    const runs = (await db.sql("SELECT id, period_start::text AS ps FROM public.payroll_runs WHERE state = 'DRAFT'")).rows as { id: string; ps: string }[];
    for (const run of runs) {
      await db.sql("SELECT private.compute_payslip($1, $2)", [run.id, beaE]);
      const s = await slip(run.id, beaE);
      const sss = s.notes.filter((n: { kind: string }) => n.kind === "SSS");
      expect(sss).toHaveLength(run.ps.endsWith("-01") ? 1 : 0);
      expect(s.deductions.some((l: Line) => /sss loan/i.test(l.label))).toBe(false);
    }
  });
});

function extractDay(d: string) { return Number(d.slice(8, 10)); }
function todayCutoff() {
  const t = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
  return `${t.slice(0, 8)}${Number(t.slice(8, 10)) <= 15 ? "01" : "16"}`;
}
