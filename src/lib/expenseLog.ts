// Expenses › All entries (CHRIS Dec 2, option A): every expense up to the moment the page loads, newest first, grouped by
// the day it was spent or the day it was entered, with a total for each day and the running total so far.
// Pure: the page loads the rows; this builds the list.
import { isPreV1 } from "./v1";
import { AD_VAT, lastDay, type AdsAuto, type Branch, type Category, type PayrollAuto, type Scope } from "./expenses";
import { MANILA } from "./dates";

export type By = "spent" | "recorded";
/** A typed expense with who entered it and when. */
export type LogExpense = {
  id: string; branch_id: string | null; category_id: string; spent_on: string; amount_cents: number; description: string;
  payee: string | null; paid_via: string | null; receipt_paths: string[]; created_at: string; created_by: string;
};
/** The few columns every expense needs for the totals (all time). */
export type LightExpense = Pick<LogExpense, "branch_id" | "spent_on" | "amount_cents" | "created_at">;

export type LogRow = {
  key: string; day: string; time: string | null; at: string; text: string; category: string; branch: string; by: string | null; via: string | null;
  spentOn: string; cents: number; auto: "PAYROLL" | "META_ADS" | null; id?: string; receipts: string[];
  /** The running total with this row included (everything at or below it in the list). */
  soFar: number;
};
export type LogDay = { day: string; rows: LogRow[]; cents: number };
export type Log = {
  days: LogDay[]; total: number; sinceV1: number; today: number; todayCount: number; week: number; weekFrom: string; month: number;
  entries: number; since: string | null; older: { days: number; cents: number }; adsThrough: string | null;
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const VIA: Record<string, string> = { CASH: "Cash", BANK: "Bank", GCASH: "GCash", CARD: "Card", OTHER: "Other" };
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: MANILA, year: "numeric", month: "2-digit", day: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-US", { timeZone: MANILA, hour: "numeric", minute: "2-digit" });
/** Manila calendar day and time of a saved timestamp. */
export const manilaDay = (ts: string) => dayFmt.format(new Date(ts));
export const manilaTime = (ts: string) => timeFmt.format(new Date(ts));
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
/** Monday of the week the day is in. */
export const weekStart = (d: string) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));

const inScope = (scope: Scope, branch: string | null) => scope === null || (scope === "company" ? branch === null : branch === scope);
const dayOf = (by: By, e: LightExpense) => (by === "spent" ? e.spent_on : manilaDay(e.created_at));

/**
 * Salaries (one row per final payroll cutoff, on its last day) and Meta ad spend with VAT (one row per day; a month with
 * only the monthly figure gets one row on its last day, or today). On All branches each row adds up every branch;
 * on a branch tab only that branch's part shows. Automatic rows sit on their own day in both views.
 */
export function autoRows(input: { today: string; scope: Scope; cats: Category[]; payroll: PayrollAuto[]; ads: AdsAuto[]; branches: Branch[] }): Omit<LogRow, "soFar">[] {
  const { today, scope, cats, branches } = input;
  const bName = new Map(branches.map((b) => [b.id, b.name]));
  const byCode = new Map(branches.map((b) => [b.code, b.id]));
  const payCat = cats.find((c) => c.auto_source === "PAYROLL");
  const adsCat = cats.find((c) => c.auto_source === "META_ADS");
  const out: Omit<LogRow, "soFar">[] = [];
  const label = (b: string | null) => (b ? bName.get(b) ?? "Branch" : "Company-wide");
  if (payCat) {
    const runs = new Map<string, { start: string; end: string; per: Map<string | null, number> }>();
    for (const p of input.payroll) {
      if (p.end > today) continue;
      const b = p.branch_id && bName.has(p.branch_id) ? p.branch_id : null; // HQ / work-from-home staff = company-wide
      if (!inScope(scope, b)) continue;
      const r = runs.get(p.run) ?? { start: p.start, end: p.end, per: new Map() };
      r.per.set(b, (r.per.get(b) ?? 0) + p.gross_cents);
      runs.set(p.run, r);
    }
    for (const [run, r] of runs) {
      const cut = `${MON[Number(r.start.slice(5, 7)) - 1]} ${Number(r.start.slice(8))}–${Number(r.end.slice(8))}`;
      const parts = [...r.per.entries()];
      out.push({ key: `pay-${run}`, day: r.end, time: null, at: `${r.end}T15:59:00Z`, text: `Salaries, ${cut} cutoff`, category: payCat.name,
        branch: parts.length === 1 ? label(parts[0][0]) : "All branches", by: "Payroll", via: null, spentOn: r.end,
        cents: parts.reduce((s, [, c]) => s + c, 0), auto: "PAYROLL", receipts: [] });
    }
  }
  if (adsCat) {
    const per = new Map<string, { day: string; cents: number; branches: Set<string>; monthly: boolean }>();
    for (const a of input.ads) {
      const b = byCode.get(a.branch);
      if (!b || !inScope(scope, b)) continue;
      const ym = a.d.slice(0, 7);
      const day = a.monthly ? (today.startsWith(ym) ? today : `${ym}-${String(lastDay(ym)).padStart(2, "0")}`) : a.d;
      if (day > today) continue;
      const r = per.get(day) ?? { day, cents: 0, branches: new Set<string>(), monthly: false };
      r.cents += a.cents; r.branches.add(b); r.monthly ||= !!a.monthly;
      per.set(day, r);
    }
    for (const r of per.values()) {
      out.push({ key: `ads-${r.day}`, day: r.day, time: null, at: `${r.day}T15:58:00Z`, text: r.monthly ? "Meta ad spend*, month so far" : "Meta ad spend*",
        category: adsCat.name, branch: r.branches.size === 1 ? label([...r.branches][0]) : "All branches", by: r.monthly ? "Ads page" : "Windsor",
        via: null, spentOn: r.day, cents: Math.round(r.cents * AD_VAT), auto: "META_ADS", receipts: [] });
    }
  }
  return out;
}

/**
 * The list. `all` = every typed expense (light columns, for the totals); `recent` = the full rows of the days shown
 * (from `from` to today); `auto` = automatic rows from autoRows (already scoped).
 */
export function buildLog(input: {
  by: By; today: string; from: string; scope: Scope; branches: Branch[]; cats: Category[];
  all: LightExpense[]; recent: LogExpense[]; auto: Omit<LogRow, "soFar">[]; names: Map<string, string>; adsThrough?: string | null;
}): Log {
  const { by, today, from, scope } = input;
  const cat = new Map(input.cats.map((c) => [c.id, c.name]));
  const bName = new Map(input.branches.map((b) => [b.id, b.name]));
  const all = input.all.filter((e) => inScope(scope, e.branch_id));
  const auto = input.auto.filter((r) => r.day <= today);

  // Totals over everything entered (both views add up to the same all-time total).
  const items = [...all.map((e) => ({ day: dayOf(by, e), cents: e.amount_cents })), ...auto.map((r) => ({ day: r.day, cents: r.cents }))];
  const total = items.reduce((s, x) => s + x.cents, 0);
  const wk = weekStart(today), ym = today.slice(0, 7);
  const sumIf = (f: (d: string) => boolean) => items.filter((x) => f(x.day)).reduce((s, x) => s + x.cents, 0);
  const todayCount = all.filter((e) => dayOf(by, e) === today).length;
  const olderItems = items.filter((x) => x.day < from);
  const since = items.reduce<string | null>((m, x) => (!m || x.day < m ? x.day : m), null);

  // The days shown, newest first; within a day the latest entry first.
  const rows: Omit<LogRow, "soFar">[] = [
    ...input.recent.filter((e) => inScope(scope, e.branch_id)).map((e) => ({
      key: e.id, id: e.id, day: dayOf(by, e), time: manilaTime(e.created_at), at: e.created_at, text: e.description,
      category: cat.get(e.category_id) ?? "Other", branch: e.branch_id ? bName.get(e.branch_id) ?? "Branch" : "Company-wide",
      by: input.names.get(e.created_by) ?? "a former user", via: e.paid_via ? VIA[e.paid_via] ?? e.paid_via : null,
      spentOn: e.spent_on, cents: e.amount_cents, auto: null, receipts: e.receipt_paths,
    })),
    ...auto,
  ].filter((r) => r.day >= from && r.day <= today);
  // Spent view: same day → latest entered first. Recorded view: latest entered first (automatic rows close their day).
  rows.sort((a, b) => b.day.localeCompare(a.day) || new Date(b.at).getTime() - new Date(a.at).getTime() || b.cents - a.cents);

  let left = total;
  const days: LogDay[] = [];
  for (const r of rows) {
    const row: LogRow = { ...r, soFar: left };
    left -= r.cents;
    const d = days[days.length - 1];
    if (d && d.day === r.day) { d.rows.push(row); d.cents += r.cents; } else days.push({ day: r.day, rows: [row], cents: r.cents });
  }
  return {
    days, total, sinceV1: sumIf((d) => !isPreV1(d) && d <= today), today: sumIf((d) => d === today), todayCount, week: sumIf((d) => d >= wk && d <= today), weekFrom: wk,
    month: sumIf((d) => d.startsWith(ym) && d <= today), entries: all.length, since,
    older: { days: new Set(olderItems.map((x) => x.day)).size, cents: olderItems.reduce((s, x) => s + x.cents, 0) },
    adsThrough: input.adsThrough ?? null,
  };
}
