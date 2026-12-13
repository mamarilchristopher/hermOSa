// update-0135 (CHRIS Dec 13): "Barbie Arms Trio" logged with Session No. 2 or 3 pays ₱50, applied to past entries too.
// All people, services and amounts are DEMO fixtures.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, gm: Person, staff: Person;
let ana: string, bea: string, FV: string, org: string, d2: string, d3: string, trio: string;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const lines = async (id: string) =>
  (await db.sql("SELECT role, amount_cents::int AS c FROM public.commission_lines WHERE service_log_id = $1 ORDER BY role DESC", [id])).rows;
const svc = async (name: string, price: number | null, fixed: number | null, active = true) =>
  (await db.sql(`INSERT INTO public.services (organization_id, name, price_cents, commission_cents, active, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [org, name, price, fixed, active, owner.appUserId])).rows[0].id as string;
const log = async (date: string, service: string, type: string, partner: string | null, amount: number, session: number, approve = true) => {
  const r = await db.rpc(staff, "aal1", "log_visit", [FV, date, service, amount, type, ana, partner, null, null, "PAID", true]);
  expect(r).toMatchObject({ ok: true });
  await db.sql("UPDATE public.service_logs SET session_no = $2 WHERE id = $1", [r.id, session]);
  if (approve) expect((await db.rpc(owner, "aal2", "decide_service_log", [r.id, true, null])).ok).toBe(true);
  return r.id as string;
};
const run = async (apply: boolean) => (await db.sql("SELECT * FROM private.barbie_trio_session_0135($1)", [apply])).rows;

beforeAll(async () => {
  db = await TestDb.create();
  await db.sql(`UPDATE public.organizations SET payroll_rules = coalesce(payroll_rules, '{}'::jsonb) || '{"commission_from": "2026-01-01"}'`);
  FV = db.branches.FAIRVIEW;
  owner = await db.person("Owner", [["OWNER", null]]);
  gm = await db.person("General Manager", [["MANAGER", null]]);
  staff = await db.person("Fairview Staff", [["CLINICIAN", "FAIRVIEW"]]);
  ana = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Ana", "CMA", true, staff.appUserId, true])).id;
  bea = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Bea", "CMA", true, null, true])).id;
  org = (await db.sql("SELECT id FROM public.organizations LIMIT 1")).rows[0].id;
  trio = await svc("Barbie Arms Trio", 600_000, 30_000);
  d2 = await svc("Barbie Arms Trio 2nd dose", 0, 5_000, false); // switched off: the update turns it on
  d3 = await svc("Barbie Arms Trio 3rd dose", 0, 5_000);
}, 60_000);
afterAll(async () => db?.close());

describe("Barbie Arms Trio sessions 2 and 3 (update-0135)", () => {
  it("re-works Trio session 2 / 3 entries to ₱50, keeps session 1, final payslips and rejected entries", async () => {
    const paidLog = await log("2026-10-02", trio, "SOLO", null, 200_000, 2);
    await db.rpc(owner, "aal2", "save_pay_settings", [ana, "MONTHLY", 2_000_000, 0, false, false, false, null]);
    const pr = await db.rpc(gm, "aal1", "open_payroll", ["2026-10-07"]);
    expect(await db.rpc(owner, "aal2", "finalize_payroll", [pr.id])).toMatchObject({ ok: true });

    const first = await log(today(), trio, "SOLO", null, 600_000, 1);
    const s2 = await log(today(), trio, "SOLO", null, 200_000, 2);
    const s2pair = await log(today(), trio, "LEAD", bea, 200_000, 2);
    const rejected = await log(today(), trio, "SOLO", null, 200_000, 3, false);
    expect((await db.rpc(owner, "aal2", "decide_service_log", [rejected, false, "DEMO wrong entry"])).ok).toBe(true);
    expect(await lines(s2)).toEqual([{ role: "SOLO", c: 10_000 }]); // the bug: 5% of ₱2,000
    expect(await lines(first)).toEqual([{ role: "SOLO", c: 30_000 }]);

    const look = await run(false);
    expect(look.find((r) => r.part === "PRICE LIST" && r.service === "Barbie Arms Trio 2nd dose")?.result).toBe("WOULD BE SWITCHED ON");
    expect(await lines(s2)).toEqual([{ role: "SOLO", c: 10_000 }]);

    const done = await run(true);
    expect((await db.sql("SELECT active FROM public.services WHERE id = $1", [d2])).rows[0].active).toBe(true);
    expect(await lines(s2)).toEqual([{ role: "SOLO", c: 5_000 }]);
    expect(await lines(s2pair)).toEqual([{ role: "LEAD", c: 3_000 }, { role: "ASSIST", c: 2_000 }]);
    expect(await lines(first)).toEqual([{ role: "SOLO", c: 30_000 }]);
    expect(await lines(paidLog)).toEqual([{ role: "SOLO", c: 10_000 }]); // on a final payslip: kept
    expect(await lines(rejected)).toEqual([{ role: "SOLO", c: 10_000 }]); // rejected: skipped
    const old = done.filter((r) => r.part === "OLD ENTRY");
    expect(old.filter((r) => r.result === "FIXED")).toHaveLength(3);
    expect(old.filter((r) => r.result.startsWith("NOT CHANGED"))).toHaveLength(1);
    expect(old.reduce((a, r) => a + Number(r.change_cents ?? 0), 0)).toBe(-10_000);

    // The dose items pay ₱50 whatever was paid (₱2,000 or ₱0), which is what the app now saves sessions 2 / 3 as.
    const viaD2 = await log(today(), d2, "SOLO", null, 200_000, 2);
    const viaD3 = await log(today(), d3, "SOLO", null, 0, 3);
    expect(await lines(viaD2)).toEqual([{ role: "SOLO", c: 5_000 }]);
    expect(await lines(viaD3)).toEqual([{ role: "SOLO", c: 5_000 }]);

    expect((await run(true)).filter((r) => r.result === "FIXED" || r.result === "SWITCHED ON")).toEqual([]);
    await expect(db.as(staff, "aal1", "SELECT * FROM private.barbie_trio_session_0135(true)")).rejects.toThrow();

    // The undo (Library file, not a migration) puts the old amounts back. The Library is only mounted in Claude's workspace.
    let undo = "";
    try { undo = readFileSync("/mnt/project-files/hermosa-os/setup/update-0135-undo.sql", "utf8"); } catch { return; }
    await db.sql(undo);
    expect(await lines(s2)).toEqual([{ role: "SOLO", c: 10_000 }]);
    expect(await lines(s2pair)).toEqual([{ role: "LEAD", c: 6_000 }, { role: "ASSIST", c: 4_000 }]);
  });
});
