// update-0128 (v1.16.0): ad spend only from live Windsor data. DEMO rows only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, gm: Person, staff: Person;
let secret: string;
const QC = "103117851723422", FV = "101404945363588", MK = "257589974108824", RESORT = "999000111";

beforeAll(async () => {
  db = await TestDb.create();
  owner = await db.person("Owner", [["OWNER", null]]);
  gm = await db.person("General Manager", [["MANAGER", null]]);
  staff = await db.person("Fairview Staff", [["CLINICIAN", "FAIRVIEW"]]);
  secret = (await db.sql("SELECT value FROM private.app_settings WHERE key = 'push_secret'")).rows[0].value;
}, 60_000);
afterAll(async () => db?.close());

const row = (o: Record<string, unknown>) => ({
  date: "2025-03-05", account_id: "225597135818478", account_name: "DEMO account", actor_id: QC, campaign_id: "c1", campaign: "DEMO Hiko",
  adset_id: "s1", adset_name: "DEMO set", ad_id: "a1", ad_name: "DEMO ad", spend: 100.5, impressions: 1000, reach: 800, clicks: 10,
  actions_onsite_conversion_messaging_conversation_started_7d: 7, ...o,
});
const anon = async (fn: string, args: unknown[]) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(", ");
  return (await db.as(null, "aal1", `SELECT public.${fn}(${ph}) AS r`, args)).rows[0].r;
};
const monthly = async (month: string) =>
  (await db.sql(`SELECT b.code, a.service, a.spend_cents::int c, a.messages m FROM public.ad_spend_monthly a JOIN public.branches b ON b.id = a.branch_id
                 WHERE a.month = $1 ORDER BY b.code, a.service`, [month])).rows;

describe("shared rules", () => {
  it("service keywords and hiring match the app", async () => {
    const svc = async (c: string) => (await db.sql("SELECT private.ads_service($1, '', '') s", [c])).rows[0].s;
    expect(await svc("QC | HIKO | SALES")).toBe("HIKO");
    expect(await svc("Glow drip promo")).toBe("GLUTA");
    expect(await svc("Non invasive lift")).toBe("GLUTA");
    expect(await svc("Carbon laser")).toBe("OTHER");
    expect((await db.sql("SELECT private.ads_is_hiring('QC | We are HIRING', NULL, NULL) h")).rows[0].h).toBe(true);
  });
});

describe("rebuild, check, replace", () => {
  let run: string;

  it("only owners start a pull; Sync now waits until the numbers are live", async () => {
    expect(await db.rpc(staff, "aal1", "ads_sync_start", ["REBUILD", "2025-03-01", "2025-04-30"])).toMatchObject({ ok: false });
    expect(await db.rpc(gm, "aal1", "ads_sync_start", ["REBUILD", "2025-03-01", "2025-04-30"])).toMatchObject({ ok: false });
    expect(await db.rpc(owner, "aal2", "ads_sync_start", ["MANUAL", "2025-03-01", "2025-03-10"])).toEqual({ ok: false, error: "NOT_LIVE" });
    expect(await db.rpc(owner, "aal2", "ads_sync_start", ["SOMETHING", "2025-03-01", "2025-03-10"])).toEqual({ ok: false, error: "BAD_REQUEST" });
    const r = await db.rpc(owner, "aal2", "ads_sync_start", ["REBUILD", "2025-03-01", "2025-04-30"]);
    expect(r.ok).toBe(true);
    run = r.run;
  });

  it("Rebuild rows go to the holding table: Hermosa pages only, no hiring ads, nothing in the app changes", async () => {
    const before = (await db.sql("SELECT count(*)::int n FROM ads_feed.meta_ads_daily")).rows[0].n;
    const rows = [
      row({}),
      row({ ad_id: "a2", actor_id: FV, campaign: "DEMO Glow drip", spend: "50", actions_onsite_conversion_messaging_conversation_started_7d: "3" }),
      row({ ad_id: "a3", actor_id: RESORT, spend: 999 }), // resort page: left out
      row({ ad_id: "a4", campaign: "QC | HIRING", spend: 400 }), // hiring: left out
      row({ ad_id: null, spend: 10 }), // no ad id: left out
      row({ ad_id: "a5", date: "2025-02-28", spend: 10 }), // outside the chunk: left out
    ];
    expect(await db.rpc(owner, "aal2", "ads_feed_ingest", [run, "2025-03-01", "2025-03-31", JSON.stringify(rows), null])).toEqual({ ok: true, rows: 2 });
    expect(await db.rpc(owner, "aal2", "ads_feed_ingest", [run, "2025-04-01", "2025-04-30", JSON.stringify([row({ date: "2025-04-02", ad_id: "a6", actor_id: MK, campaign: "DEMO promo", spend: 20 })]), null])).toEqual({ ok: true, rows: 1 });
    // Sending a chunk again replaces it.
    expect(await db.rpc(owner, "aal2", "ads_feed_ingest", [run, "2025-04-01", "2025-04-30", JSON.stringify([row({ date: "2025-04-02", ad_id: "a6", actor_id: MK, campaign: "DEMO promo", spend: 25 })]), null])).toEqual({ ok: true, rows: 1 });
    expect((await db.sql("SELECT count(*)::int n FROM ads_feed.meta_ads_stage WHERE run_id = $1", [run])).rows[0].n).toBe(3);
    expect((await db.sql("SELECT count(*)::int n FROM ads_feed.meta_ads_daily")).rows[0].n).toBe(before);
  });

  it("bad requests are refused", async () => {
    expect(await db.rpc(owner, "aal2", "ads_feed_ingest", [run, "2025-01-01", "2025-01-31", "[]", null])).toEqual({ ok: false, error: "BAD_REQUEST" }); // outside the run
    expect(await db.rpc(owner, "aal2", "ads_feed_ingest", [run, "2025-03-01", "2025-03-31", JSON.stringify([{ date: "March" }]), null])).toEqual({ ok: false, error: "BAD_ROW" });
    expect(await db.rpc(gm, "aal1", "ads_feed_ingest", [run, "2025-03-01", "2025-03-31", "[]", null])).toEqual({ ok: false, error: "FORBIDDEN" });
    expect(await anon("ads_feed_ingest", [run, "2025-03-01", "2025-03-31", "[]", "wrong"])).toEqual({ ok: false, error: "FORBIDDEN" });
  });

  it("the check shows the app's totals next to Windsor's per month and branch", async () => {
    expect(await db.rpc(owner, "aal2", "ads_sync_report", [run, true, 3, null, null])).toEqual({ ok: true });
    const old = await db.sql(`SELECT b.code, sum(a.spend_cents)::int c FROM public.ad_spend_monthly a JOIN public.branches b ON b.id = a.branch_id
                              WHERE a.month = '2025-03-01' GROUP BY 1`);
    const c = await db.rpc(owner, "aal2", "ads_rebuild_compare", [run]);
    expect(c).toMatchObject({ ok: true, run, from: "2025-03-01", to: "2025-04-30", rows: 3 });
    expect(c.months.length).toBe(8); // 2 months x 4 clinics
    expect(c.months.slice(0, 4).map((m: any) => m.branch)).toEqual(["QC_MAIN", "FAIRVIEW", "STA_MARIA", "MARIKINA"]);
    const qc = c.months.find((m: any) => m.month === "2025-03-01" && m.branch === "QC_MAIN");
    expect(qc.new).toBe(10050);
    expect(qc.old).toBe(old.rows.find((r: any) => r.code === "QC_MAIN")?.c ?? 0);
    expect(c.months.find((m: any) => m.month === "2025-04-01" && m.branch === "MARIKINA").new).toBe(2500);
    expect(await db.rpc(gm, "aal1", "ads_rebuild_compare", [run])).toEqual({ ok: false, error: "FORBIDDEN" });
    const s = await db.rpc(gm, "aal1", "ads_sync_status", []);
    expect(s).toMatchObject({ ok: true, live_from: null, scheduled: false, pending_rebuild: run });
    expect(await db.rpc(staff, "aal1", "ads_sync_status", [])).toEqual({ ok: false, error: "FORBIDDEN" });
  });

  it("typing monthly spend still works before Replace", async () => {
    const r = await db.rpc(owner, "aal2", "save_ad_spend", [JSON.stringify([{ month: "2026-06-01", branch: "QC_MAIN", service: "HIKO", spend_cents: 100000, messages: 5 }])]);
    expect(r).toEqual({ ok: true, saved: 1 });
  });

  it("Replace keeps a backup, loads Windsor's rows, rebuilds the months and locks typing", async () => {
    const totalBefore = (await db.sql("SELECT count(*)::int n FROM public.ad_spend_monthly")).rows[0].n;
    const feedBefore = (await db.sql("SELECT count(*)::int n FROM ads_feed.meta_ads_daily")).rows[0].n;
    expect(await db.rpc(gm, "aal1", "ads_rebuild_replace", [run])).toMatchObject({ ok: false });
    expect(await db.rpc(owner, "aal2", "ads_rebuild_replace", [run])).toEqual({ ok: true, rows: 3, monthly: 3 });
    expect((await db.sql("SELECT count(*)::int n FROM private.ad_spend_monthly_backup_0128")).rows[0].n).toBe(totalBefore);
    expect((await db.sql("SELECT count(*)::int n FROM private.meta_ads_daily_backup_0128")).rows[0].n).toBe(feedBefore);
    expect(await monthly("2025-03-01")).toEqual([
      { code: "FAIRVIEW", service: "GLUTA", c: 5000, m: 3 },
      { code: "QC_MAIN", service: "HIKO", c: 10050, m: 7 },
    ]);
    expect(await monthly("2025-04-01")).toEqual([{ code: "MARIKINA", service: "OTHER", c: 2500, m: 7 }]);
    expect((await db.sql("SELECT count(*)::int n FROM public.ad_spend_monthly WHERE month < '2025-03-01'")).rows[0].n).toBe(0);
    expect((await db.sql("SELECT _source s FROM ads_feed.meta_ads_daily WHERE ad_id = 'a1'")).rows).toEqual([{ s: "windsor_api" }]);
    expect((await db.sql("SELECT count(*)::int n FROM ads_feed.meta_ads_stage")).rows[0].n).toBe(0);
    expect(await db.rpc(owner, "aal2", "ads_rebuild_replace", [run])).toEqual({ ok: false, error: "ALREADY_REPLACED" });
    expect(await db.rpc(gm, "aal1", "save_ad_spend", [JSON.stringify([{ month: "2026-06-01", branch: "QC_MAIN", service: "HIKO", spend_cents: 1, messages: 0 }])])).toEqual({ ok: false, error: "LIVE_FEED" });
    expect((await db.rpc(owner, "aal2", "ads_sync_status", [])).live_from).toBe("2025-03-01");
    expect(await db.auditCount("AD_SPEND_REPLACED")).toBe(1);
  });

  it("a second Replace doesn't overwrite the first backup", async () => {
    const r = await db.rpc(owner, "aal2", "ads_sync_start", ["REBUILD", "2025-04-01", "2025-04-30"]);
    await db.rpc(owner, "aal2", "ads_feed_ingest", [r.run, "2025-04-01", "2025-04-30", JSON.stringify([row({ date: "2025-04-03", ad_id: "a7", spend: 30 })]), null]);
    await db.rpc(owner, "aal2", "ads_sync_report", [r.run, true, 1, null, null]);
    const backup = (await db.sql("SELECT count(*)::int n FROM private.ad_spend_monthly_backup_0128")).rows[0].n;
    expect((await db.rpc(owner, "aal2", "ads_rebuild_replace", [r.run])).ok).toBe(true);
    expect((await db.sql("SELECT count(*)::int n FROM private.ad_spend_monthly_backup_0128")).rows[0].n).toBe(backup);
    expect(await monthly("2025-04-01")).toEqual([{ code: "QC_MAIN", service: "HIKO", c: 3000, m: 7 }]);
    expect((await db.rpc(owner, "aal2", "ads_sync_status", [])).live_from).toBe("2025-03-01"); // keeps the earliest
  });

  it("a failed Rebuild can't be swapped in", async () => {
    const r = await db.rpc(owner, "aal2", "ads_sync_start", ["REBUILD", "2025-03-01", "2025-03-31"]);
    await db.rpc(owner, "aal2", "ads_feed_ingest", [r.run, "2025-03-01", "2025-03-31", JSON.stringify([row({ spend: 1 })]), null]);
    await db.rpc(owner, "aal2", "ads_sync_report", [r.run, false, 0, "Windsor said no", null]);
    expect(await db.rpc(owner, "aal2", "ads_rebuild_replace", [r.run])).toEqual({ ok: false, error: "RUN_NOT_OK" });
  });
});

describe("once live", () => {
  it("the 3-hourly call (shared secret) replaces the days and rebuilds those months", async () => {
    const run = (await db.sql(`INSERT INTO private.ads_sync_runs (organization_id, kind, date_from, date_to)
      SELECT id, 'SCHEDULED', '2025-03-01', '2025-03-10' FROM public.organizations LIMIT 1 RETURNING id`)).rows[0].id;
    const r = await anon("ads_feed_ingest", [run, "2025-03-01", "2025-03-10", JSON.stringify([row({ spend: 200 }), row({ ad_id: "a8", campaign: "DEMO HIKO", spend: 1 })]), secret]);
    expect(r).toEqual({ ok: true, rows: 2 });
    // QC Hiko: 200 + 1; Fairview's a2 (Mar 5) was in the window and wasn't sent again, so it is gone.
    expect(await monthly("2025-03-01")).toEqual([{ code: "QC_MAIN", service: "HIKO", c: 20100, m: 14 }]);
    // An empty answer for days that had spend keeps the old rows.
    expect(await anon("ads_feed_ingest", [run, "2025-03-01", "2025-03-10", "[]", secret])).toEqual({ ok: false, error: "EMPTY" });
    expect(await anon("ads_sync_report", [run, true, 2, null, secret])).toEqual({ ok: true });
    expect(await anon("ads_feed_ingest", [run, "2025-03-01", "2025-03-10", "[]", secret])).toEqual({ ok: false, error: "NO_RUN" }); // finished
  });

  it("owners can Sync now (up to 62 days)", async () => {
    const today = (await db.sql("SELECT ((now() AT TIME ZONE 'Asia/Manila')::date)::text d")).rows[0].d;
    const from = (await db.sql("SELECT ((now() AT TIME ZONE 'Asia/Manila')::date - 10)::text d")).rows[0].d;
    expect((await db.rpc(owner, "aal2", "ads_sync_start", ["MANUAL", from, today])).ok).toBe(true);
    expect(await db.rpc(owner, "aal2", "ads_sync_start", ["MANUAL", "2025-01-01", today])).toEqual({ ok: false, error: "BAD_REQUEST" });
  });

  it("the 3-hourly ping: without pg_net the run is logged as failed", async () => {
    await db.sql("SELECT private.ads_sync_tick()");
    const { rows } = await db.sql("SELECT kind, ok, note, (date_to - date_from) span FROM private.ads_sync_runs ORDER BY started_at DESC LIMIT 1");
    expect(rows[0]).toMatchObject({ kind: "SCHEDULED", ok: false });
    expect([10, 35]).toContain(rows[0].span);
    expect(rows[0].note).toMatch(/pg_net/);
  });

  it("signed-in people can't read the run log, the holding table or the private functions", async () => {
    await expect(db.as(owner, "aal2", "SELECT * FROM private.ads_sync_runs")).rejects.toThrow();
    await expect(db.as(owner, "aal2", "SELECT * FROM ads_feed.meta_ads_stage")).rejects.toThrow();
    await expect(db.as(owner, "aal2", "SELECT private.ads_sync_tick()")).rejects.toThrow();
    await expect(db.as(owner, "aal2", "SELECT private.ads_rebuild_monthly(gen_random_uuid(), '2025-01-01', '2025-01-31')")).rejects.toThrow();
  });

  it("the pull address follows the app's own address", async () => {
    const { rows } = await db.sql("SELECT value FROM private.app_settings WHERE key = 'ads_sync_url'");
    expect(rows[0].value).toBe("https://hermosaos.com/api/ads/windsor-sync");
  });
});
