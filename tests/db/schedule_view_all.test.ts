// update-0122 (CHRIS Dec 7): every CMA sees the whole published week (all branches), view only. DEMO fixtures.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, gm: Person, ana: Person, mia: Person;
let anaE: string, miaE: string;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const nextMonday = () => { let d = addDays(today(), 1); while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = addDays(d, 1); return d; };

beforeAll(async () => {
  db = await TestDb.create();
  owner = await db.person("Owner", [["OWNER", null]]);
  gm = await db.person("General Manager", [["MANAGER", null]]);
  ana = await db.person("Ana", [["CLINICIAN", "FAIRVIEW"]]);
  mia = await db.person("Mia", [["CLINICIAN", "MARIKINA"]]);
  anaE = (await db.rpc(owner, "aal2", "save_employee", [null, db.branches.FAIRVIEW, "DEMO Ana", "CMA", true, ana.appUserId, true])).id;
  miaE = (await db.rpc(owner, "aal2", "save_employee", [null, db.branches.MARIKINA, "DEMO Mia", "CMA", true, mia.appUserId, true])).id;
  for (const [e, b] of [[anaE, db.branches.FAIRVIEW], [miaE, db.branches.MARIKINA]])
    expect((await db.rpc(gm, "aal1", "save_schedule_pattern", [e, b, [1], "10:00", "19:00"])).ok).toBe(true);
}, 60_000);
afterAll(async () => db?.close());

describe("CMAs see the whole approved week", () => {
  it("a Marikina CMA sees Fairview's published week, never a draft, and can't edit", async () => {
    const mon = nextMonday();
    await db.rpc(gm, "aal1", "generate_week", [mon]);
    const draft = await db.rpc(mia, "aal1", "week_schedule", [mon]);
    expect(draft.shifts.length).toBe(0);
    await db.rpc(gm, "aal1", "publish_week", [mon]);
    const w = await db.rpc(mia, "aal1", "week_schedule", [mon]);
    expect(w.shifts.filter((s: { employee_id: string }) => s.employee_id === anaE).length).toBe(7);
    expect(w.people.map((p: { name: string }) => p.name).sort()).toEqual(["DEMO Ana", "DEMO Mia"]);
    expect(w.people.every((p: { can_edit: boolean; pattern: unknown }) => !p.can_edit && p.pattern === null)).toBe(true);
    expect((await db.rpc(mia, "aal1", "save_shift", [anaE, mon, true, null, null, null, null])).ok).toBe(false);
    // The next week, still a draft, stays hidden.
    await db.rpc(gm, "aal1", "generate_week", [addDays(mon, 7)]);
    expect((await db.rpc(mia, "aal1", "week_schedule", [addDays(mon, 7)])).shifts.length).toBe(0);
  });
});
