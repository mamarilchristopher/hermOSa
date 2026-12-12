// update-0129 (CHRIS Dec 11): Barbie Arms 2nd and 3rd session commission = ₱50 each, applied to past entries too.
// All people, services and amounts are DEMO fixtures.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, gm: Person, staff: Person;
let ana: string, bea: string, FV: string, org: string, d2: string, d3: string, trio: string, all: string;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const lines = async (id: string) =>
  (await db.sql("SELECT role, amount_cents::int AS c FROM public.commission_lines WHERE service_log_id = $1 ORDER BY role DESC", [id])).rows;
const svc = async (name: string, price: number | null, fixed: number | null) =>
  (await db.sql(`INSERT INTO public.services (organization_id, name, price_cents, commission_cents, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [org, name, price, fixed, owner.appUserId])).rows[0].id as string;
const commission = async (id: string) => (await db.sql("SELECT commission_cents::int c FROM public.services WHERE id = $1", [id])).rows[0].c;
const log = async (date: string, service: string, type: string, partner: string | null, amount = 0) => {
  const r = await db.rpc(staff, "aal1", "log_visit", [FV, date, service, amount, type, ana, partner, null, null, "PAID", true]);
  expect(r).toMatchObject({ ok: true });
  expect((await db.rpc(owner, "aal2", "decide_service_log", [r.id, true, null])).ok).toBe(true);
  return r.id as string;
};
const run = async (apply: boolean) => (await db.sql("SELECT * FROM private.barbie_dose_commission_0129($1)", [apply])).rows;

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
  // The live app paid ₱100 a session; set the demo items up that way.
  d2 = await svc("Barbie Arms Trio 2nd dose", 0, 10_000);
  d3 = await svc("Barbie Arms Trio 3rd dose", 0, 10_000);
  trio = await svc("Barbie Arms Trio", 800_000, 30_000);
  all = await svc("Barbie Arms Trio (All Doses)", 800_000, 40_000);
}, 60_000);
afterAll(async () => db?.close());

describe("Barbie Arms 2nd / 3rd session commission (update-0129)", () => {
  it("sets ₱50 on the 2nd and 3rd session items, re-works past entries, and keeps final payslips", async () => {
    const paidLog = await log("2026-10-02", d2, "SOLO", null);
    await db.rpc(owner, "aal2", "save_pay_settings", [ana, "MONTHLY", 2_000_000, 0, false, false, false, null]);
    const pr = await db.rpc(gm, "aal1", "open_payroll", ["2026-10-07"]);
    expect(await db.rpc(owner, "aal2", "finalize_payroll", [pr.id])).toMatchObject({ ok: true });

    const solo = await log(today(), d2, "SOLO", null);
    const pair = await log(today(), d3, "LEAD", bea);
    const first = await log(today(), trio, "SOLO", null, 800_000);
    expect(await lines(solo)).toEqual([{ role: "SOLO", c: 10_000 }]);
    expect(await lines(pair)).toEqual([{ role: "LEAD", c: 6_000 }, { role: "ASSIST", c: 4_000 }]);

    // Looking first changes nothing.
    const look = await run(false);
    expect(look.filter((r) => r.part === "PRICE LIST").map((r) => r.result)).toEqual(["WOULD BE UPDATED", "WOULD BE UPDATED"]);
    expect(await commission(d2)).toBe(10_000);
    expect(await lines(solo)).toEqual([{ role: "SOLO", c: 10_000 }]);

    const done = await run(true);
    expect(await commission(d2)).toBe(5_000);
    expect(await commission(d3)).toBe(5_000);
    expect(await commission(trio)).toBe(30_000);
    expect(await commission(all)).toBe(40_000);
    expect(await lines(solo)).toEqual([{ role: "SOLO", c: 5_000 }]);
    expect(await lines(pair)).toEqual([{ role: "LEAD", c: 3_000 }, { role: "ASSIST", c: 2_000 }]);
    expect(await lines(first)).toEqual([{ role: "SOLO", c: 30_000 }]);
    expect(await lines(paidLog)).toEqual([{ role: "SOLO", c: 10_000 }]); // on a final payslip: kept
    const old = done.filter((r) => r.part === "OLD ENTRY");
    expect(old.filter((r) => r.result === "FIXED")).toHaveLength(3); // solo + lead + assistant shares
    expect(old.filter((r) => r.result.startsWith("NOT CHANGED"))).toHaveLength(1);
    expect(old.reduce((a, r) => a + Number(r.change_cents ?? 0), 0)).toBe(-10_000);

    // New entries pay ₱50 from now on; running it again changes nothing; staff cannot run it.
    const next = await log(today(), d3, "SOLO", null);
    expect(await lines(next)).toEqual([{ role: "SOLO", c: 5_000 }]);
    const again = await run(true);
    expect(again.filter((r) => r.result === "FIXED" || r.result === "UPDATED")).toEqual([]);
    expect((await db.sql("SELECT count(*)::int n FROM public.audit_events WHERE action = 'BARBIE_DOSE_COMMISSION_0129'")).rows[0].n).toBe(4);
    await expect(db.as(staff, "aal1", "SELECT * FROM private.barbie_dose_commission_0129(true)")).rejects.toThrow();
    // The result table at the bottom of the file runs (in look-only mode here) and lists each part.
    const file = readFileSync("supabase/migrations/20261211000129_barbie_dose_commission.sql", "utf8");
    const tail = file.slice(file.indexOf("WITH r AS")).replace("(true)", "(false)");
    const shown = (await db.sql(tail)).rows;
    expect(shown.some((r) => r.part === "PRICE LIST" && r.result === "ALREADY ₱50")).toBe(true);
    expect(shown.some((r) => r.result === "TOTAL")).toBe(true);
  });

  it("the undo file (Library, not a migration) puts the old amounts back", async () => {
    const undo = "/mnt/project-files/hermosa-os/setup/update-0129-undo.sql";
    let text: string;
    try { text = readFileSync(undo, "utf8"); } catch { return; } // the Library is only mounted in Claude's workspace
    await db.sql(text);
    expect(await commission(d2)).toBe(10_000);
    expect(await commission(d3)).toBe(10_000);
    const solo = (await db.sql("SELECT l.id FROM public.service_logs l WHERE l.service_id = $1 AND l.commission_type = 'SOLO' AND l.service_date = $2 ORDER BY l.created_at LIMIT 1", [d2, today()])).rows[0].id;
    expect(await lines(solo)).toEqual([{ role: "SOLO", c: 10_000 }]);
  });
});
