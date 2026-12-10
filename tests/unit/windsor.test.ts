// v1.16.0 (update-0128): live Windsor ad spend. DEMO rows; Windsor and the database are fakes.
import { describe, expect, it } from "vitest";
import { HISTORY_FROM, keepHermosa, monthChunks, pullWindsor, syncRange, windsorConfig, windsorUrl } from "../../src/lib/windsor";

const KEY = "demo-windsor-key-1234567890";
const QC = "103117851723422", RESORT = "999000111";
const r = (o: Record<string, unknown>) => ({ date: "2026-12-05", actor_id: QC, ad_id: "a1", adset_id: "s1", campaign: "DEMO Hiko", spend: 10, ...o });
const fakeFetch = (status: number, body: unknown, seen: string[] = []) =>
  (async (url: string) => { seen.push(String(url)); return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch;

describe("windsor config and URL", () => {
  it("needs the Cloudflare secret", () => {
    expect(windsorConfig({}).ready).toBe(false);
    expect(windsorConfig({ WINDSOR_API_KEY: "  " }).ready).toBe(false);
    expect(windsorConfig({ WINDSOR_API_KEY: ` ${KEY} ` })).toEqual({ ready: true, key: KEY });
  });
  it("asks the facebook connector for the range and the stored fields", () => {
    const u = new URL(windsorUrl(KEY, "2026-12-01", "2026-12-10"));
    expect(u.origin + u.pathname).toBe("https://connectors.windsor.ai/facebook");
    expect(u.searchParams.get("date_from")).toBe("2026-12-01");
    expect(u.searchParams.get("date_to")).toBe("2026-12-10");
    expect(u.searchParams.get("fields")!.split(",")).toEqual(expect.arrayContaining(["date", "account_id", "actor_id", "ad_id", "spend", "actions_onsite_conversion_messaging_conversation_started_7d"]));
    expect(HISTORY_FROM).toBe("2025-01-01");
  });
});

describe("keepHermosa", () => {
  it("keeps Hermosa-page ads in range from any account; drops other pages, hiring, no ad id, out of range", () => {
    const rows = keepHermosa([
      r({}), r({ ad_id: "a2", account_id: "other-account" }), r({ ad_id: "a3", actor_id: RESORT }), r({ ad_id: "a4", campaign: "QC | HIRING" }),
      r({ ad_id: null }), r({ ad_id: "a6", date: "2026-11-30" }), r({ ad_id: 7, actor_id: Number(QC), date: "2026-12-06T00:00:00" }), null, "x",
    ], "2026-12-01", "2026-12-10");
    expect(rows.map((x) => x.ad_id)).toEqual(["a1", "a2", "7"]);
    expect(rows[2]).toMatchObject({ date: "2026-12-06", actor_id: QC });
    expect(rows[0].impressions).toBeNull();
  });
  it("keeps each ad set's targeting on its latest day only", () => {
    const t = { geo_locations: { custom_locations: [{ radius: 4 }] } };
    const rows = keepHermosa([r({ adset_targeting: t }), r({ date: "2026-12-06", ad_id: "a1", adset_targeting: t }), r({ date: "2026-12-06", ad_id: "b", adset_id: "s2", adset_targeting: "{}" })], "2026-12-01", "2026-12-10");
    expect(rows.map((x) => x.adset_targeting)).toEqual([null, JSON.stringify(t), "{}"]);
  });
});

describe("pullWindsor", () => {
  it("returns Windsor's rows, filtered", async () => {
    const seen: string[] = [];
    const p = await pullWindsor(KEY, "2026-12-01", "2026-12-10", fakeFetch(200, { data: [r({}), r({ actor_id: RESORT })] }, seen));
    expect(p).toMatchObject({ ok: true, seen: 2 });
    expect(p.ok && p.rows.length).toBe(1);
    expect(seen[0]).toContain("api_key=");
  });
  it("errors never show the key", async () => {
    const p = await pullWindsor(KEY, "2026-12-01", "2026-12-10", fakeFetch(401, { error: `Invalid api_key ${KEY}` }));
    expect(p.ok).toBe(false);
    expect(!p.ok && p.error).toMatch(/refused the key/);
    expect(!p.ok && p.error).not.toContain(KEY);
    expect(await pullWindsor(KEY, "2026-12-01", "2026-12-10", fakeFetch(429, {}))).toMatchObject({ ok: false, error: expect.stringMatching(/limit/) });
    expect(await pullWindsor(KEY, "2026-12-10", "2026-12-01", fakeFetch(200, { data: [] }))).toEqual({ ok: false, error: "Bad date range." });
    const down = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect(await pullWindsor(KEY, "2026-12-01", "2026-12-10", down)).toEqual({ ok: false, error: "Couldn't reach Windsor." });
  });
});

describe("monthChunks", () => {
  it("splits a range into calendar months", () => {
    expect(monthChunks("2025-01-01", "2025-03-10")).toEqual([["2025-01-01", "2025-01-31"], ["2025-02-01", "2025-02-28"], ["2025-03-01", "2025-03-10"]]);
    expect(monthChunks("2026-11-30", "2026-12-10")).toEqual([["2026-11-30", "2026-11-30"], ["2026-12-01", "2026-12-10"]]);
    expect(monthChunks("2024-02-10", "2024-02-29")).toEqual([["2024-02-10", "2024-02-29"]]);
    // 2-month pieces (Rebuild): never more than 62 days, Jan 2025 to Dec 2026 in 12 calls.
    const two = monthChunks("2025-01-01", "2026-12-11", 2);
    expect(two.length).toBe(12);
    expect(two[0]).toEqual(["2025-01-01", "2025-02-28"]);
    expect(two.at(-1)).toEqual(["2026-11-01", "2026-12-11"]);
    expect(Math.max(...two.map(([a, b]) => (Date.parse(b) - Date.parse(a)) / 86_400_000))).toBeLessThanOrEqual(62);
  });
});

describe("syncRange", () => {
  const db = (answers: Record<string, unknown> = {}) => {
    const calls: [string, Record<string, unknown>][] = [];
    const rpc = async (fn: string, args: Record<string, unknown>) => {
      calls.push([fn, args]);
      const a = answers[fn];
      return typeof a === "function" ? a(args) : { data: a ?? { ok: true, rows: (args.p_rows as unknown[] | undefined)?.length ?? 0 }, error: null };
    };
    return { rpc, calls };
  };

  it("without the key it reports the run as not set up", async () => {
    const d = db();
    const res = await syncRange({ rpc: d.rpc, run: "run1", from: "2026-12-01", to: "2026-12-10", secret: "s", env: {} });
    expect(res).toEqual({ ok: false, error: "Not set up yet: Cloudflare secret WINDSOR_API_KEY missing." });
    expect(d.calls).toEqual([["ads_sync_report", { p_run: "run1", p_ok: false, p_rows: 0, p_note: res.ok ? null : res.error, p_secret: "s" }]]);
  });

  it("pulls month by month, sends each month, and reports the total", async () => {
    const d = db();
    const urls: string[] = [];
    const f = (async (url: string) => {
      urls.push(String(url));
      const from = new URL(String(url)).searchParams.get("date_from")!;
      return new Response(JSON.stringify({ data: [r({ date: from }), r({ date: from, ad_id: "a2" })] }), { status: 200 });
    }) as unknown as typeof fetch;
    const res = await syncRange({ rpc: d.rpc, run: "run2", from: "2026-10-25", to: "2026-12-10", secret: null, env: { WINDSOR_API_KEY: KEY }, f });
    expect(res).toEqual({ ok: true, rows: 4 });
    expect(urls.length).toBe(2);
    expect(d.calls.map(([fn, a]) => [fn, a.p_from ?? null, a.p_to ?? null])).toEqual([
      ["ads_feed_ingest", "2026-10-25", "2026-11-30"], ["ads_feed_ingest", "2026-12-01", "2026-12-10"], ["ads_sync_report", null, null],
    ]);
    expect(d.calls[2][1]).toMatchObject({ p_ok: true, p_rows: 4, p_note: null, p_secret: null });
  });

  it("an empty Windsor answer for days with spend keeps the old rows and says so", async () => {
    const d = db({ ads_feed_ingest: { ok: false, error: "EMPTY" } });
    const res = await syncRange({ rpc: d.rpc, run: "run3", from: "2026-12-01", to: "2026-12-10", secret: "s", env: { WINDSOR_API_KEY: KEY }, f: fakeFetch(200, { data: [] }) });
    expect(res).toEqual({ ok: false, error: "Windsor sent no rows for 2026-12-01 to 2026-12-10; kept the old ones." });
  });

  it("before update-0128 is run it says so; a Windsor error stops before saving anything", async () => {
    const d = db({ ads_feed_ingest: () => ({ data: null, error: { code: "PGRST202" } }) });
    expect(await syncRange({ rpc: d.rpc, run: "r", from: "2026-12-01", to: "2026-12-10", secret: "s", env: { WINDSOR_API_KEY: KEY }, f: fakeFetch(200, { data: [r({})] }) }))
      .toEqual({ ok: false, error: "The owner needs to run update-0128 in Supabase first." });
    const d2 = db();
    const res = await syncRange({ rpc: d2.rpc, run: "r", from: "2026-12-01", to: "2026-12-10", secret: "s", env: { WINDSOR_API_KEY: KEY }, f: fakeFetch(500, { message: "boom" }) });
    expect(res).toEqual({ ok: false, error: "Windsor answered 500: boom." });
    expect(d2.calls.map(([fn]) => fn)).toEqual(["ads_sync_report"]);
  });
});
