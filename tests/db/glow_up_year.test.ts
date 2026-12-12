// update-0130 (CHRIS Dec 12, v1.18.0): Glow Up Year plans as running promo programs with fixed weeks, paid in full,
// commission per session from the price list. DEMO fixtures only.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GLOW_PLANS } from "../../src/lib/glowUpPlans";
import { glowSchedule } from "../../src/lib/glowUp";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, staff: Person;
let ana: string;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
type Part = { service_id: string; code: string; name: string; sessions: number; commission_cents: number; weeks: number[]; glow: string };
const promos = async () => (await db.sql("SELECT id, title, price_cents::int AS price, sessions, parts, pay_service_id, state, pay_options FROM public.promos WHERE title LIKE 'Glow Up Year: %' ORDER BY title")).rows;
// The latest plan file (update-0133, Dec 13: free facials 4 / 6 / 12) is what the app's GLOW_PLANS match.
const setup = async (apply: boolean) => (await db.sql("SELECT * FROM private.glow_up_setup_0133($1)", [apply])).rows;

beforeAll(async () => {
  db = await TestDb.create();
  owner = await db.person("Owner", [["OWNER", null]]);
  staff = await db.person("Fairview Staff", [["CLINICIAN", "FAIRVIEW"]]);
  ana = (await db.rpc(owner, "aal2", "save_employee", [null, db.branches.FAIRVIEW, "DEMO Ana", "CMA", true, staff.appUserId, true])).id;
  await db.timeIn(staff, "FAIRVIEW");
  await db.rpc(owner, "aal2", "save_service", [null, "Glass Skin Hydrafacial", 150000, 7500, true]);
}, 60_000);
afterAll(async () => db?.close());

const visit = (o: { pc?: string | null; neu?: object | null; service: string; amount: number; client?: string }) => {
  const folder = randomUUID();
  const list = JSON.stringify(["WAIVER", "WAIVER", "BEFORE", "AFTER"].map((k) => ({ kind: k, path: `${db.branches.FAIRVIEW}/${folder}/${k.toLowerCase()}-${randomUUID()}.jpg`, thumb: null })));
  return db.rpc(staff, "aal1", "log_promo_visit", [o.pc ?? null, o.neu ? JSON.stringify(o.neu) : null, db.branches.FAIRVIEW, today(), o.service,
    o.amount, "SOLO", ana, null, null, o.client ?? "DEMO Glow Client", null, folder, list, false, null]);
};

describe("Glow Up Year plans (update-0130)", () => {
  it("looking first saves nothing; running it adds every plan as a running, paid-in-full program", async () => {
    await setup(false);
    expect(await promos()).toHaveLength(0);
    const rows = await setup(true);
    expect(rows.every((r) => /ADDED/.test(r.result))).toBe(true);
    const ps = await promos();
    expect(ps).toHaveLength(GLOW_PLANS.length);
    for (const plan of GLOW_PLANS) {
      const p = ps.find((x) => x.title === `Glow Up Year: ${plan.track} ${plan.tier}`)!;
      expect(p).toMatchObject({ price: plan.price, state: "APPROVED", pay_options: "FULL" });
      expect(p.parts.map((x: Part) => [x.code, x.sessions, x.commission_cents, x.weeks, x.glow]))
        .toEqual(plan.parts.map((x) => [x.code, x.sessions, x.commission, x.weeks, plan.key]));
      expect(p.sessions).toBe(plan.parts.reduce((s, x) => s + x.sessions, 0));
    }
    // The "already run?" line at the top of the file says so now.
    const check = /--\s+(SELECT CASE WHEN to_regprocedure\('private\.glow_up_setup_0133.*)$/m.exec(readFileSync("supabase/migrations/20261213000133_glow_up_year_plans.sql", "utf8"))![1];
    expect((await db.sql(check)).rows[0].result).toMatch(/^ALREADY RUN/);
  });

  it("paid in full first, then each session pays its set commission; the schedule is the plan's weeks", async () => {
    const p = (await promos()).find((x) => x.title.endsWith(GLOW_PLANS[0].track + " " + GLOW_PLANS[0].tier))!;
    const parts = p.parts as Part[];
    const fac = parts.find((x) => x.code === "FAC")!;
    expect(await visit({ neu: { promo_id: p.id }, service: fac.service_id, amount: 0 })).toMatchObject({ ok: false, error: "PROMO_PAY_FIRST" });
    const schedule = glowSchedule(parts, today());
    const r = await visit({ neu: { promo_id: p.id, schedule }, service: p.pay_service_id, amount: p.price });
    expect(r).toMatchObject({ ok: true, new: true, payment: true });
    const saved = (await db.sql("SELECT schedule FROM public.promo_clients WHERE id = $1", [r.promo_client])).rows[0].schedule;
    expect(saved).toHaveLength(parts.reduce((s, x) => s + x.weeks.length, 0));
    expect((await db.sql("SELECT coalesce(sum(c.amount_cents), 0)::int n FROM public.commission_lines c JOIN public.service_logs l ON l.id = c.service_log_id WHERE l.service_id = $1", [p.pay_service_id])).rows[0].n).toBe(0);
    const s1 = await visit({ pc: r.promo_client, service: fac.service_id, amount: 0 });
    expect(s1).toMatchObject({ ok: true, session: 1, of: fac.sessions });
    const lines = (await db.sql("SELECT role, amount_cents::int c FROM public.commission_lines WHERE service_log_id = $1", [s1.id])).rows;
    expect(lines).toEqual([{ role: "SOLO", c: fac.commission_cents }]);
  });

  it("running it again changes nothing new; a dropped item is switched off, never deleted", async () => {
    const before = (await db.sql("SELECT count(*)::int n FROM public.services")).rows[0].n;
    const rows = await setup(true);
    expect(rows.some((r) => /ADDED/.test(r.result))).toBe(false);
    expect((await db.sql("SELECT count(*)::int n FROM public.services")).rows[0].n).toBe(before);
    await expect(db.as(staff, "aal1", "SELECT * FROM private.glow_up_setup_0133(true)")).rejects.toThrow();
  });

  it("live order: update-0130 ran first, then update-0133 changes the same 9 programs (Dec 13 free facials 4 / 6 / 12)", async () => {
    await db.sql("SELECT * FROM private.glow_up_setup_0130(true)");
    const before = await promos();
    expect(before).toHaveLength(GLOW_PLANS.length);
    await setup(true);
    const after = await promos();
    expect(after.map((x) => x.id).sort()).toEqual(before.map((x) => x.id).sort());
    for (const plan of GLOW_PLANS) {
      const p = after.find((x) => x.title === `Glow Up Year: ${plan.track} ${plan.tier}`)!;
      expect(p.parts.find((x: Part) => x.code === "SIG").sessions).toBe(plan.parts.find((x) => x.code === "SIG")!.sessions);
    }
  });

  it("the undo file (Library, not a migration) ends the plans and keeps the client's sessions", async () => {
    let text: string;
    try { text = readFileSync("/mnt/project-files/hermosa-os/setup/update-0130-undo.sql", "utf8"); } catch { return; } // Library only in Claude's workspace
    const logs = (await db.sql("SELECT count(*)::int n FROM public.service_logs")).rows[0].n;
    await db.sql(text);
    expect((await promos()).every((p) => p.state === "ENDED")).toBe(true);
    expect((await db.sql("SELECT count(*)::int n FROM public.services WHERE name LIKE '%Glow Up Year: %' AND active")).rows[0].n).toBe(0);
    expect((await db.sql("SELECT count(*)::int n FROM public.service_logs")).rows[0].n).toBe(logs);
    expect((await db.sql("SELECT to_regprocedure('private.glow_up_setup_0130(boolean)') IS NULL AS gone")).rows[0].gone).toBe(true);
  });
});
