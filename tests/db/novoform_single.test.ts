// update-0134 (CHRIS Dec 13): NovoForm Phase 1-4 single sessions, 5% commission per session. DEMO fixtures only.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { Person, TestDb } from "./harness";
import { sortServices } from "../../src/lib/serviceOrder";

let db: TestDb; let owner: Person;
beforeAll(async () => {
  db = await TestDb.create();
  owner = await db.person("Owner", [["OWNER", null]]);
  await db.rpc(owner, "aal2", "save_service", [null, "DEMO Facial", 100000, 5000, true]);
}, 60_000);
afterAll(async () => db?.close());

const rows = async () => (await db.sql("SELECT name, price_cents::int p, commission_cents::int c, active FROM public.services WHERE lower(name) LIKE 'novoform phase % single session' ORDER BY name")).rows;

it("adds the 4 single sessions at 5% commission; running it twice is harmless", async () => {
  const sql = readFileSync("supabase/migrations/20261213000134_novoform_single_sessions.sql", "utf8");
  const check = /--\s+(SELECT CASE WHEN .*)$/m.exec(sql)![1];
  expect((await db.sql(check)).rows[0].result).toMatch(/^NOT RUN YET/);
  await db.sql(sql); await db.sql(sql);
  expect(await rows()).toEqual([
    { name: "NovoForm Phase 1 Single Session", p: 550000, c: 27500, active: true },
    { name: "NovoForm Phase 2 Single Session", p: 650000, c: 32500, active: true },
    { name: "NovoForm Phase 3 Single Session", p: 850000, c: 42500, active: true },
    { name: "NovoForm Phase 4 Single Session", p: 1050000, c: 52500, active: true },
  ]);
  for (const r of await rows()) expect(r.c).toBe(r.p * 0.05);
  expect((await db.sql(check)).rows[0].result).toMatch(/^ALREADY RUN/);
  const names = ["NovoForm Phase 2 (4+1)", "Zeta", "NovoForm Phase 1 Single Session", "Hiko Deluxe", "NovoForm Phase 1 (4+1)", "NovoForm Phase 2 Single Session"];
  expect(sortServices(names.map((name) => ({ name }))).map((x) => x.name)).toEqual(
    ["Hiko Deluxe", "NovoForm Phase 1 Single Session", "NovoForm Phase 1 (4+1)", "NovoForm Phase 2 Single Session", "NovoForm Phase 2 (4+1)", "Zeta"]);
});
