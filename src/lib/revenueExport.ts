// v1.15.0 (update-0127, CHRIS Dec 10 2026): daily sales per clinic branch to a Google Sheet for Eustaril Pulse (ROAS).
// The database builds the rows (private.revenue_daily_rows); this turns them into the Sheet tab and writes it.
// Cloudflare secrets: GOOGLE_SA_JSON (the service account's JSON key), REVENUE_SHEET_ID (the spreadsheet), optional
// REVENUE_SHEET_TAB (default hermosa_revenue_daily). Nothing else is needed: the app never holds a database key.
import { parseServiceAccount, replaceTab, type Cell } from "./googleSheets";

export const REVENUE_HEADER = ["date", "branch_code", "revenue", "paid_lines", "ad_sourced_revenue", "fb_ig_booking_revenue", "basis", "updated_at"];
export const DEFAULT_TAB = "hermosa_revenue_daily";
/** [date, branch_code, revenue, paid_lines, ad_sourced_revenue, fb_ig_booking_revenue, basis] as the database sends them. */
export type RevenueRow = [string, string, number | string, number | null, number | string | null, number | string | null, string];

/** Manila time as 2026-12-11T02:00:04+08:00. */
export function manilaStamp(d = new Date()): string {
  const m = new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 19);
  return `${m}+08:00`;
}

const num = (v: number | string | null): number | null => (v === null || v === undefined || v === "" ? null : Number(v));

/** Checks the rows (shape only: no personal data can pass) and adds the header and updated_at. */
export function revenueValues(rows: unknown, stamp: string): Cell[][] | null {
  if (!Array.isArray(rows) || rows.length > 20_000) return null;
  const out: Cell[][] = [REVENUE_HEADER];
  for (const r of rows as unknown[]) {
    if (!Array.isArray(r) || r.length !== 7) return null;
    const [date, code, rev, lines, ad, fbig, basis] = r as RevenueRow;
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    if (typeof code !== "string" || !/^[A-Z][A-Z0-9_]{1,31}$/.test(code)) return null;
    if (basis !== "service_log" && basis !== "historical") return null;
    const vals = [num(rev), num(lines), num(ad), num(fbig)];
    if (vals.some((v) => v !== null && !Number.isFinite(v)) || vals[0] === null) return null;
    out.push([date, code, vals[0], vals[1], vals[2], vals[3], basis, stamp]);
  }
  return out;
}

export type ExportConfig = { ready: boolean; sheetId: string | null; tab: string; serviceEmail: string | null; missing: string[] };

export function exportConfig(env: Record<string, string | undefined> = process.env): ExportConfig {
  const sa = parseServiceAccount(env.GOOGLE_SA_JSON);
  const sheetId = (env.REVENUE_SHEET_ID ?? "").trim() || null;
  const tab = (env.REVENUE_SHEET_TAB ?? "").trim() || DEFAULT_TAB;
  const missing = [...(sa ? [] : ["GOOGLE_SA_JSON"]), ...(sheetId ? [] : ["REVENUE_SHEET_ID"])];
  return { ready: missing.length === 0, sheetId, tab, serviceEmail: sa?.client_email ?? null, missing };
}

export const sheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit`;

/** Writes the rows to the Sheet. Returns how many data rows were written, or why it couldn't. */
export async function writeRevenue(rows: unknown, f: typeof fetch = fetch, env: Record<string, string | undefined> = process.env, now = new Date()):
  Promise<{ ok: true; rows: number } | { ok: false; error: string }> {
  const cfg = exportConfig(env);
  if (!cfg.ready) return { ok: false, error: `Not set up yet: Cloudflare secret ${cfg.missing.join(" and ")} missing.` };
  const values = revenueValues(rows, manilaStamp(now));
  if (!values) return { ok: false, error: "The rows from the database didn't look right; nothing was written." };
  try {
    const r = await replaceTab(parseServiceAccount(env.GOOGLE_SA_JSON)!, cfg.sheetId!, cfg.tab, values, f);
    return { ok: true, rows: r.rows };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 280) : "Couldn't write the Sheet." };
  }
}
