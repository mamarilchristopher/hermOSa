// update-0124 (CHRIS Dec 8): Acne Control + PDT 4+1 and Hifu Face and Neck 2+1 packages. DEMO database only.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TestDb } from "./harness";

let db: TestDb;
beforeAll(async () => {
  db = await TestDb.create();
  const owner = await db.person("Owner", [["OWNER", null]]);
  await db.rpc(owner, "aal2", "save_service", [null, "DEMO Facial", 100000, 5000, true]); // the clinic has a service list
}, 60_000);
afterAll(async () => db?.close());

const pkgs = async () => (await db.sql(
  `SELECT name, price_cents::int p, commission_cents::int c, session_prices::int[] s, active FROM public.services
   WHERE name IN ('Acne Control + PDT 4+1', 'Hifu Face and Neck 2+1') ORDER BY name`)).rows;

describe("update-0124 packages", () => {
  it("adds both packages, priced like every other package (the migration ran before any owner existed: run it now)", async () => {
    const first = (await db.sql("SELECT * FROM private.packages_0124(true)")).rows;
    expect(first.map((x) => x.result)).toEqual(["ADDED", "ADDED"]);
    const r = await pkgs();
    expect(r).toEqual([
      { name: "Acne Control + PDT 4+1", p: 0, c: 5999, s: [150000, 150000, 150000, 149900, 0], active: true },
      { name: "Hifu Face and Neck 2+1", p: 0, c: 13333, s: [400000, 400000, 0], active: true },
    ]);
    expect(r[0].s.reduce((a: number, b: number) => a + b, 0)).toBe(599900);
  });
  it("a second run changes nothing, and the already-run check says so", async () => {
    const again = (await db.sql("SELECT * FROM private.packages_0124(true)")).rows;
    expect(again.map((x) => x.result)).toEqual(["ALREADY THERE", "ALREADY THERE"]);
    const file = readFileSync(join(__dirname, "../../supabase/migrations/20261208000124_two_packages.sql"), "utf8");
    const check = file.split("\n").find((l) => l.startsWith("--   SELECT CASE"))!.replace(/^--\s+/, "");
    expect((await db.sql(check)).rows[0].result).toMatch(/^ALREADY RUN/);
  });
  it("a switched-off copy is put back on with the right schedule", async () => {
    await db.sql("UPDATE public.services SET active = false, session_prices = NULL WHERE name = 'Hifu Face and Neck 2+1'");
    const r = (await db.sql("SELECT * FROM private.packages_0124(true)")).rows;
    expect(r.find((x) => x.service === "Hifu Face and Neck 2+1")!.result).toBe("UPDATED");
    expect((await pkgs())[1]).toMatchObject({ c: 13333, s: [400000, 400000, 0], active: true });
  });
});
