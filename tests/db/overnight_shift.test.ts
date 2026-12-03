// update-0114 (CHRIS Dec 3): a CSR shift 5 PM to 1 AM is one shift; the time-out after midnight closes the earlier day's time-in. DEMO fixtures only.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, ana: Person, bea: Person;
let anaE: string, beaE: string, FV: string;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const photo = (p: Person) => `${p.appUserId}/${randomUUID()}.jpg`;

beforeAll(async () => {
  db = await TestDb.create();
  FV = db.branches.FAIRVIEW;
  owner = await db.person("Owner", [["OWNER", null]]);
  ana = await db.person("Ana", [["CSR", null]]);
  bea = await db.person("Bea", [["CSR", null]]);
  anaE = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Ana", "CSR", true, ana.appUserId, true])).id;
  beaE = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Bea", "CSR", true, bea.appUserId, true])).id;
}, 60_000);
afterAll(async () => db?.close());

/** A time-in `hoursAgo` hours ago, recorded on yesterday's date (as if made before midnight). */
async function inYesterday(emp: string, who: Person, hoursAgo: number) {
  await db.sql(`INSERT INTO public.time_punches (organization_id, employee_id, user_id, branch_id, kind, punched_at, work_date)
    SELECT organization_id, id, $2, $3, 'IN', now() - make_interval(hours => $4), $5::date FROM public.employees WHERE id = $1`,
    [emp, who.appUserId, FV, hoursAgo, addDays(today(), -1)]);
}
const punches = async (emp: string) => (await db.sql("SELECT kind, work_date::text d FROM public.time_punches WHERE employee_id = $1 ORDER BY punched_at", [emp])).rows;

describe("overnight shift", () => {
  it("time out after midnight closes yesterday's time-in (one shift); a new time-in waits for it", async () => {
    await inYesterday(anaE, ana, 8);
    expect(await db.rpc(ana, "aal1", "clock_punch", ["IN", FV, photo(ana), null, null, null])).toMatchObject({ ok: false, error: "ALREADY_IN" });
    const r = await db.rpc(ana, "aal1", "clock_punch", ["OUT", FV, photo(ana), null, null, null]);
    expect(r).toMatchObject({ ok: true, kind: "OUT", work_date: addDays(today(), -1) });
    expect(await punches(anaE)).toEqual([{ kind: "IN", d: addDays(today(), -1) }, { kind: "OUT", d: addDays(today(), -1) }]);
    // next time in starts today's shift
    expect(await db.rpc(ana, "aal1", "clock_punch", ["IN", FV, photo(ana), null, null, null])).toMatchObject({ ok: true, work_date: today() });
  });

  it("forgot to time out (time-in over 20 hours ago): today starts fresh", async () => {
    await inYesterday(beaE, bea, 22);
    expect(await db.rpc(bea, "aal1", "clock_punch", ["OUT", FV, photo(bea), null, null, null])).toMatchObject({ ok: false, error: "NOT_IN" });
    expect(await db.rpc(bea, "aal1", "clock_punch", ["IN", FV, photo(bea), null, null, null])).toMatchObject({ ok: true, work_date: today() });
    expect(await db.rpc(bea, "aal1", "clock_punch", ["OUT", FV, photo(bea), null, null, null])).toMatchObject({ ok: true, work_date: today() });
  });
});
