import { PAGES } from "./adsAdvisor";

/**
 * update-0128 (v1.16.0, CHRIS Dec 11): Meta ad spend comes only from live Windsor.ai data.
 * The server pulls the `facebook` connector straight from Windsor's API with one key (Cloudflare secret WINDSOR_API_KEY;
 * Windsor takes it only as a query parameter, so the URL is never logged or shown). Every ad account is read, and only
 * ads that ran on the 4 Hermosa Facebook pages are kept (branch = page, CHRIS: "check it vs the page the ads are run
 * for"). Hiring ads are left out, as the old numbers did. The database does the same filtering again.
 */
export const WINDSOR_API = "https://connectors.windsor.ai/facebook";
export const WINDSOR_FIELDS = [
  "date", "account_id", "account_name", "actor_id", "campaign_id", "campaign", "adset_id", "adset_name", "ad_id", "ad_name",
  "spend", "impressions", "reach", "frequency", "clicks", "actions_onsite_conversion_messaging_conversation_started_7d",
  "adset_daily_budget", "campaign_daily_budget", "adset_effective_status", "ad_effective_status", "adset_targeting",
] as const;
export type WindsorRow = Partial<Record<(typeof WINDSOR_FIELDS)[number], string | number | null>>;
export const HISTORY_FROM = "2025-01-01";

type Env = Record<string, string | undefined>;
export function windsorConfig(env: Env = process.env) {
  const key = (env.WINDSOR_API_KEY ?? "").trim();
  return { ready: key.length >= 10, key };
}

export function windsorUrl(key: string, from: string, to: string) {
  const q = new URLSearchParams({ api_key: key, date_from: from, date_to: to, fields: WINDSOR_FIELDS.join(",") });
  return `${WINDSOR_API}?${q.toString()}`;
}

const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
export const isHiring = (r: WindsorRow) => /hiring/i.test(`${r.campaign ?? ""} | ${r.adset_name ?? ""} | ${r.ad_name ?? ""}`);

/** Keep Hermosa-page ads inside the range, only the fields we store. */
export function keepHermosa(rows: unknown[], from: string, to: string): WindsorRow[] {
  const out: WindsorRow[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const day = typeof r.date === "string" ? r.date.slice(0, 10) : null;
    if (!isDay(day) || day < from || day > to) continue;
    if (typeof r.actor_id !== "string" && typeof r.actor_id !== "number") continue;
    if (!PAGES[String(r.actor_id)] || r.ad_id === null || r.ad_id === undefined || r.ad_id === "") continue;
    const row: WindsorRow = {};
    for (const f of WINDSOR_FIELDS) {
      const v = r[f];
      row[f] = v === undefined ? null : typeof v === "number" || typeof v === "string" || v === null ? v : JSON.stringify(v);
    }
    row.date = day;
    row.actor_id = String(r.actor_id);
    row.ad_id = String(r.ad_id);
    if (isHiring(row)) continue;
    out.push(row);
  }
  // Targeting is a big JSON per row; the advisor only needs each ad set's latest, so keep it on that day only.
  const latest = new Map<string, string>();
  for (const r of out) if (r.adset_id && r.adset_targeting) { const k = String(r.adset_id); if ((latest.get(k) ?? "") < String(r.date)) latest.set(k, String(r.date)); }
  for (const r of out) if (r.adset_targeting && latest.get(String(r.adset_id)) !== r.date) r.adset_targeting = null;
  return out;
}

export type Pull = { ok: true; rows: WindsorRow[]; seen: number } | { ok: false; error: string };

/** One Windsor call for a date range. Errors never include the key. */
export async function pullWindsor(key: string, from: string, to: string, f: typeof fetch = fetch): Promise<Pull> {
  if (!isDay(from) || !isDay(to) || to < from) return { ok: false, error: "Bad date range." };
  let res: Response;
  try {
    res = await f(windsorUrl(key, from, to), { cache: "no-store", signal: AbortSignal.timeout(100_000) });
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.name === "TimeoutError" ? "Windsor took too long to answer." : "Couldn't reach Windsor." };
  }
  const j = (await res.json().catch(() => null)) as { data?: unknown; error?: unknown; message?: unknown } | null;
  if (!res.ok || !j || !Array.isArray(j.data)) {
    const said = j && typeof (j.error ?? j.message) === "string" ? String(j.error ?? j.message).replaceAll(key, "•••").slice(0, 140) : "";
    if (res.status === 401 || res.status === 403) return { ok: false, error: `Windsor refused the key${said ? `: ${said}` : ""}. Check WINDSOR_API_KEY and the Windsor plan.` };
    if (res.status === 429) return { ok: false, error: "Windsor's hourly limit was reached; the next run will try again." };
    return { ok: false, error: `Windsor answered ${res.status}${said ? `: ${said}` : ""}.` };
  }
  return { ok: true, rows: keepHermosa(j.data, from, to), seen: j.data.length };
}

/**
 * Calendar-month pieces of a range, `size` months per piece (the database takes at most 62 days per call).
 * Rebuild uses 2-month pieces so Jan 2025 to today stays well under Cloudflare's per-request call limit.
 */
export function monthChunks(from: string, to: string, size = 1): [string, string][] {
  const out: [string, string][] = [];
  let cur = from;
  while (cur <= to) {
    const [y, m] = cur.split("-").map(Number);
    const last = new Date(Date.UTC(y, m - 1 + size, 0)).toISOString().slice(0, 10);
    out.push([cur, last < to ? last : to]);
    cur = new Date(Date.UTC(y, m - 1 + size, 1)).toISOString().slice(0, 10);
  }
  return out;
}

/** Run async jobs with at most `n` at a time, keeping order. */
export async function inBatches<T, R>(items: T[], n: number, job: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await job(items[k]); }
  }));
  return out;
}

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;

/**
 * Pull a range from Windsor and hand it to the database (ads_feed_ingest), two months at a time, then report the run.
 * `secret` is the shared app secret for the scheduled call; null when an owner runs it under their own sign-in.
 */
export async function syncRange(o: { rpc: Rpc; run: string; from: string; to: string; secret: string | null; env?: Env; f?: typeof fetch }) {
  const { key, ready } = windsorConfig(o.env);
  let result: { ok: true; rows: number } | { ok: false; error: string };
  if (!ready) result = { ok: false, error: "Not set up yet: Cloudflare secret WINDSOR_API_KEY missing." };
  else {
    const parts = monthChunks(o.from, o.to, 2);
    const pulls = await inBatches(parts, 4, ([a, b]) => pullWindsor(key, a, b, o.f));
    const bad = pulls.find((p): p is { ok: false; error: string } => !p.ok);
    if (bad) result = { ok: false, error: bad.error };
    else {
      let rows = 0;
      result = { ok: true, rows: 0 };
      for (let k = 0; k < parts.length; k++) {
        const p = pulls[k] as { ok: true; rows: WindsorRow[] };
        const { data, error } = await o.rpc("ads_feed_ingest", { p_run: o.run, p_from: parts[k][0], p_to: parts[k][1], p_rows: p.rows, p_secret: o.secret });
        const d = data as { ok?: boolean; rows?: number; error?: string } | null;
        if (error || !d?.ok) {
          result = { ok: false, error: error?.code === "PGRST202" ? "The owner needs to run update-0128 in Supabase first."
            : d?.error === "EMPTY" ? `Windsor sent no rows for ${parts[k][0]} to ${parts[k][1]}; kept the old ones.`
            : `Saving ${parts[k][0].slice(0, 7)} failed${d?.error ? ` (${d.error})` : ""}.` };
          break;
        }
        rows += d.rows ?? 0;
        result = { ok: true, rows };
      }
    }
  }
  await o.rpc("ads_sync_report", { p_run: o.run, p_ok: result.ok, p_rows: result.ok ? result.rows : 0, p_note: result.ok ? null : result.error, p_secret: o.secret });
  return result;
}
