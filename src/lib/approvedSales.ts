// v0.99.3 (CHRIS Nov 28): from Nov 25 each day's sales come from the APPROVED Service log entries of that service date.
// Entries signed off later (e.g. a branch that couldn't log during an internet outage and declares the next day) fill the
// right day automatically. v0.101.2: those totals win over a typed figure (cellOf). Pending entries are counted separately.
import type { SupabaseClient } from "@supabase/supabase-js";
import { SERVICE_LOG_FROM, type StatusDay } from "./homeGlance";

type Totals = { approved: Map<string, number>; pending: Map<string, number> };

/**
 * The APPROVED and still-pending Service log totals per branch and day, from SERVICE_LOG_FROM to `end`.
 * null = the read failed (callers then keep the RPC's figures). Split out of withApprovedSales (speed, v0.106.13) so a page can
 * start this read at the same time as daily_sales_status instead of after it; the figures are the same.
 */
export async function loadApprovedTotals(supabase: SupabaseClient, end: string): Promise<Totals | null> {
  const from = SERVICE_LOG_FROM;
  const approved = new Map<string, number>(), pending = new Map<string, number>();
  if (end < from) return { approved, pending };
  for (let page = 0; page < 20; page++) {
    const { data, error } = await supabase.from("service_logs").select("id, branch_id, service_date, amount_paid_cents, state")
      .gte("service_date", from).lte("service_date", end).neq("state", "REJECTED")
      .order("id").range(page * 1000, page * 1000 + 999);
    if (error || !data) return null; // fall back to the RPC's figures rather than blank the page
    for (const l of data as { branch_id: string | null; service_date: string; amount_paid_cents: number | string; state: string }[]) {
      if (!l.branch_id) continue;
      const k = `${l.branch_id}|${l.service_date}`;
      const m = l.state === "APPROVED" ? approved : pending;
      m.set(k, (m.get(k) ?? 0) + Number(l.amount_paid_cents ?? 0));
    }
    if (data.length < 1000) break;
  }
  return { approved, pending };
}

/** daily_sales_status rows with the service log field (index 5) = approved total, plus index 6 = still waiting sign-off. */
export function mergeApprovedSales(days: StatusDay[], end: string, totals: Totals | null): StatusDay[] {
  const from = SERVICE_LOG_FROM;
  if (end < from || !totals) return days;
  const { approved, pending } = totals;
  return days.map((r): StatusDay => {
    if (r[1] < from) return r;
    const k = `${r[0]}|${r[1]}`;
    return [r[0], r[1], r[2], r[3], r[4], approved.has(k) ? approved.get(k)! : null, pending.get(k) ?? null];
  });
}

/** daily_sales_status rows with the service log field (index 5) = approved total, plus index 6 = still waiting sign-off. */
export async function withApprovedSales(supabase: SupabaseClient, days: StatusDay[], end: string): Promise<StatusDay[]> {
  if (end < SERVICE_LOG_FROM) return days;
  return mergeApprovedSales(days, end, await loadApprovedTotals(supabase, end));
}

/**
 * v1.12.1 (CHRIS Dec 8): Sales history and Missing days read the published imports (historical_sales_daily), which stopped
 * at the Service log switch, so December showed ₱0. Same rule as the other pages: from SERVICE_LOG_FROM a branch-day's
 * APPROVED Service log total wins over an imported or typed figure, and a day with only approved entries counts too.
 * Days are [branch_id, date, cents] rows; days outside [start, end] are left as they are.
 */
export function mergeApprovedDays(days: [string, string, number][], start: string, end: string, totals: Totals | null): [string, string, number][] {
  if (!totals || end < SERVICE_LOG_FROM) return days;
  const from = start > SERVICE_LOG_FROM ? start : SERVICE_LOG_FROM;
  const out = days.filter((d) => d[1] < from || d[1] > end || !totals.approved.has(`${d[0]}|${d[1]}`));
  for (const [k, cents] of totals.approved) {
    const [branch, date] = k.split("|");
    if (date >= from && date <= end) out.push([branch, date, cents]);
  }
  return out.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
}
