// update-0099 (CHRIS Nov 27): Ads advisor daily feed. Windsor's login writes one table only; the Ads page reads it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, gm: Person, staff: Person, finance: Person;

beforeAll(async () => {
  db = await TestDb.create();
  owner = await db.person("Owner", [["OWNER", null]]);
  gm = await db.person("General Manager", [["MANAGER", null]]);
  staff = await db.person("Fairview Staff", [["CLINICIAN", "FAIRVIEW"]]);
  finance = await db.person("Finance", [["FINANCE", null]]);
}, 60_000);
afterAll(async () => db?.close());

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());

describe("feed reader", () => {
  it("starts with the Oct 20 – Nov 27 data and each ad set's targeting", async () => {
    const { rows } = await db.sql("SELECT count(*)::int n, min(date)::text a, max(date)::text b, count(adset_targeting)::int t FROM ads_feed.meta_ads_daily WHERE _source = 'seed'");
    expect(rows[0]).toEqual({ n: 677, a: "2026-10-20", b: "2026-11-27", t: 8 });
  });

  it("management and finance read it; clinic staff can't", async () => {
    const r = await db.rpc(owner, "aal2", "ads_feed_rows", ["2026-10-01"]);
    expect(r.ok).toBe(true);
    expect(r.rows.length).toBeGreaterThan(0);
    expect(Object.keys(r.targeting).length).toBe(8);
    expect((await db.rpc(gm, "aal1", "ads_feed_rows", [null])).ok).toBe(true);
    expect((await db.rpc(finance, "aal2", "ads_feed_rows", [null])).ok).toBe(true);
    expect(await db.rpc(staff, "aal1", "ads_feed_rows", [null])).toEqual({ ok: false, error: "FORBIDDEN" });
    await expect(db.as(owner, "aal2", "SELECT * FROM ads_feed.meta_ads_daily")).rejects.toThrow();
  });

  it("a re-sent day: the newest copy wins; other pages are left out", async () => {
    const d = today();
    await db.sql(`INSERT INTO ads_feed.meta_ads_daily (date, actor_id, ad_id, ad_name, spend, _loaded_at) VALUES
      ($1, '103117851723422', 'demo-ad', 'DEMO ad', 100, now() - interval '1 hour'),
      ($1, '103117851723422', 'demo-ad', 'DEMO ad', 250, now()),
      ($1, '999', 'other-ad', 'DEMO resort ad', 900, now())`, [d]);
    const r = await db.rpc(owner, "aal2", "ads_feed_rows", [d]);
    expect(r.rows.filter((x: any) => x.aid === "demo-ad").map((x: any) => Number(x.sp))).toEqual([250]);
    expect(r.rows.some((x: any) => x.aid === "other-ad")).toBe(false);
    expect(r.last_date).toBe(d);
    await db.sql("DELETE FROM ads_feed.meta_ads_daily WHERE ad_id IN ('demo-ad', 'other-ad')");
  });
});

describe("Windsor login (removed in update-0128)", () => {
  it("the old windsor_writer login is gone or can't sign in, and can't touch the feed", async () => {
    const role = (await db.sql("SELECT rolcanlogin FROM pg_roles WHERE rolname = 'windsor_writer'")).rows[0];
    if (role) {
      expect(role.rolcanlogin).toBe(false);
      const { rows } = await db.sql("SELECT has_table_privilege('windsor_writer', 'ads_feed.meta_ads_daily', 'INSERT') i, has_schema_privilege('windsor_writer', 'ads_feed', 'USAGE') u");
      expect(rows[0]).toEqual({ i: false, u: false });
    }
    const pol = await db.sql("SELECT 1 FROM pg_policies WHERE schemaname = 'ads_feed' AND policyname = 'meta_ads_daily_windsor'");
    expect(pol.rowCount).toBe(0);
  });
});
