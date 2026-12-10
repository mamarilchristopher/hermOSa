"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { parseSourceLines, parseSpendLines, SOURCES, type Source } from "@/lib/ads";
import { writeRevenue } from "@/lib/revenueExport";
import { HISTORY_FROM, syncRange } from "@/lib/windsor";
import { manilaToday } from "@/lib/dates";
import { addDays } from "@/lib/insights";

const back = (period: string, q: Record<string, string>) => {
  const p = new URLSearchParams({ ...(period ? { p: period } : {}), ...q });
  return `/business/ads?${p.toString()}#sources`;
};
const periodOf = (fd: FormData) => String(fd.get("period") ?? "").replace(/[^0-9a-z-]/gi, "").slice(0, 10);
const NEEDS_SQL = "The owner needs to run update-0096 in Supabase first.";

/** Owners and the GM: tag where sales came from — per entry (selects) and/or pasted "SL number + source" lines. */
export async function saveSources(fd: FormData) {
  const period = periodOf(fd);
  const rows: ({ log: string; source: Source | null } | { log_no: string; source: Source })[] = [];
  for (const [k, v] of fd.entries()) {
    if (!k.startsWith("src_")) continue;
    const id = k.slice(4), val = String(v);
    if (!/^[0-9a-f-]{36}$/i.test(id) || !val) continue;
    rows.push({ log: id, source: val === "CLEAR" ? null : (SOURCES as string[]).includes(val) ? (val as Source) : null });
  }
  const pasted = parseSourceLines(String(fd.get("lines") ?? "").slice(0, 60_000));
  rows.push(...pasted.rows);
  if (!rows.length) redirect(back(period, pasted.bad.length ? { err: `Couldn't read: ${pasted.bad.slice(0, 3).join(" · ")}` } : { err: "Nothing to save: pick a source or paste SL numbers with a source." }));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_sales_sources", { p_rows: rows.slice(0, 2000) });
  if (error || !data?.ok) redirect(back(period, { err: error?.code === "PGRST202" ? NEEDS_SQL : data?.error === "FORBIDDEN" ? "Only owners and the GM can tag sources." : "Could not save. Try again." }));
  revalidatePath("/business/ads");
  const missing = (data.missing as string[]) ?? [];
  const note = [`${data.saved} saved`, missing.length ? `not found: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ` +${missing.length - 5}` : ""}` : "", pasted.bad.length ? `couldn't read ${pasted.bad.length} line${pasted.bad.length === 1 ? "" : "s"}: ${pasted.bad.slice(0, 2).join(" · ")}` : ""].filter(Boolean).join(" · ");
  redirect(back(period, { ok: note }));
}

/** Owners and the GM: add or correct monthly ad spend (pre-VAT pesos) from pasted lines. */
export async function saveSpend(fd: FormData) {
  const period = periodOf(fd);
  const { rows, bad } = parseSpendLines(String(fd.get("spend") ?? "").slice(0, 60_000));
  const to = (q: Record<string, string>) => back(period, q).replace("#sources", "#spend");
  if (bad.length) redirect(to({ err: `Couldn't read: ${bad.slice(0, 3).join(" · ")}` }));
  if (!rows.length) redirect(to({ err: "Paste at least one line." }));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_ad_spend", { p_rows: rows });
  if (error || !data?.ok) redirect(to({ err: error?.code === "PGRST202" ? NEEDS_SQL : data?.error === "FORBIDDEN" ? "Only owners and the GM can add ad spend." : data?.error === "LIVE_FEED" ? "Ad spend now comes from Windsor every 3 hours, so typing is off." : "Could not save. Check the lines and try again." }));
  revalidatePath("/business/ads");
  redirect(to({ ok: `${data.saved} line${data.saved === 1 ? "" : "s"} of ad spend saved` }));
}

/** update-0127 (v1.15.0): owners rebuild the Eustaril Pulse Sheet tab now (rows up to today, read under their own sign-in). */
export async function syncRevenueNow(fd: FormData) {
  const period = periodOf(fd);
  const to = (q: Record<string, string>) => back(period, q).replace("#sources", "#pulse");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("revenue_export_rows");
  if (error || !data?.ok) redirect(to({ perr: error?.code === "PGRST202" ? "The owner needs to run update-0127 in Supabase first." : data?.error === "FORBIDDEN" ? "Only owners can sync the Sheet." : "Could not read the sales. Try again." }));
  const result = await writeRevenue(data.rows);
  await supabase.rpc("revenue_export_report", { p_run: data.run, p_ok: result.ok, p_rows: result.ok ? result.rows : 0, p_note: result.ok ? null : result.error, p_secret: null });
  revalidatePath("/business/ads");
  redirect(to(result.ok ? { pok: `Sheet updated: ${result.rows.toLocaleString("en-US")} rows, up to ${data.through}` } : { perr: result.error }));
}

// update-0128 (v1.16.0): live Windsor ad spend. Owners pull under their own sign-in (no shared secret needed).
const NEEDS_0128 = "The owner needs to run update-0128 in Supabase first.";
const toWindsor = (period: string, q: Record<string, string>) => back(period, q).replace("#sources", "#windsor");
const startErr = (code?: string, e?: string) =>
  code === "PGRST202" ? NEEDS_0128 : e === "FORBIDDEN" ? "Only owners can pull from Windsor." : e === "NOT_LIVE" ? "Rebuild and Replace first; Sync now works once the numbers are live." : "Could not start. Try again.";

async function pull(kind: "MANUAL" | "REBUILD", fd: FormData) {
  const period = periodOf(fd);
  const today = manilaToday();
  const from = kind === "MANUAL" ? addDays(today, -10) : HISTORY_FROM;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ads_sync_start", { p_kind: kind, p_from: from, p_to: today });
  if (error || !data?.ok) redirect(toWindsor(period, { werr: startErr(error?.code, data?.error) }));
  const result = await syncRange({ rpc: (fn, args) => supabase.rpc(fn, args), run: data.run, from, to: today, secret: null });
  revalidatePath("/business/ads");
  revalidatePath("/business/ads/advisor");
  const n = result.ok ? result.rows.toLocaleString("en-US") : "";
  redirect(toWindsor(period, result.ok
    ? { wok: kind === "MANUAL" ? `Pulled ${n} ad-days (last 10 days).` : `Pulled ${n} ad-days from Windsor. Check the table, then Replace.` }
    : { werr: result.error }));
}

/** Owners: pull the last 10 days from Windsor now (only once the feed is live). */
export async function windsorSyncNow(fd: FormData) { await pull("MANUAL", fd); }

/** Owners: re-pull Jan 2025 to today into the holding table, for the old vs new check. Nothing in the app changes yet. */
export async function windsorRebuild(fd: FormData) { await pull("REBUILD", fd); }

/** Owners: swap in the checked Windsor numbers (backup kept), rebuild monthly totals, switch typing off. */
export async function windsorReplace(fd: FormData) {
  const period = periodOf(fd);
  const run = String(fd.get("run") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(run)) redirect(toWindsor(period, { werr: "Rebuild from Windsor first." }));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ads_rebuild_replace", { p_run: run });
  if (error || !data?.ok) {
    const e = data?.error;
    redirect(toWindsor(period, { werr: error?.code === "PGRST202" ? NEEDS_0128 : e === "FORBIDDEN" ? "Only owners can replace the numbers."
      : e === "ALREADY_REPLACED" ? "Already replaced." : e === "RUN_NOT_OK" || e === "EMPTY" ? "That pull didn't finish. Rebuild from Windsor again." : "Could not replace. Nothing changed; try again." }));
  }
  revalidatePath("/business/ads");
  revalidatePath("/business/ads/advisor");
  redirect(toWindsor(period, { wok: `Replaced: ${Number(data.rows).toLocaleString("en-US")} ad-days and ${data.monthly} monthly lines now come from Windsor.` }));
}
