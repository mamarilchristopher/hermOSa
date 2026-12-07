/**
 * Founder dashboard (CHRIS Dec 5): one weekly call made from four charts: where the ad money goes, which branch needs
 * help, and which service to push. Pure functions over the same figures the Business page uses. Money in centavos,
 * Manila business dates (YYYY-MM-DD). Nothing is estimated: every number is a sum or a ratio of stored figures.
 */
import { addDays } from "./insights";

export type Period = "week" | "month";
export const PERIODS: Record<Period, { len: number; back: number; label: string; base: string }> = {
  week: { len: 7, back: 4, label: "Last 7 days", base: "the average of the 4 weeks before" },
  month: { len: 28, back: 1, label: "Last 28 days", base: "the 28 days before" },
};

export type Win = { from: string; to: string };
const inWin = (d: string, w: Win) => d >= w.from && d <= w.to;

/** The current window ending on `end`, and the windows before it that make "usual". */
export function frames(end: string, p: Period): { cur: Win; prev: Win[] } {
  const { len, back } = PERIODS[p];
  const cur = { from: addDays(end, -(len - 1)), to: end };
  const prev = Array.from({ length: back }, (_, i) => ({ from: addDays(end, -(len * (i + 2) - 1)), to: addDays(end, -len * (i + 1)) }));
  return { cur, prev };
}

export type Pt = { key: string; date: string; cents: number };
export type Cmp = { cur: number; base: number; change: number | null };

/** Per key: the sum in the current window, and the average sum over the windows before (null change = no baseline). */
export function compare(pts: Pt[], f: { cur: Win; prev: Win[] }): Map<string, Cmp> {
  const out = new Map<string, Cmp>();
  const get = (k: string) => out.get(k) ?? (out.set(k, { cur: 0, base: 0, change: null }), out.get(k)!);
  for (const p of pts) {
    if (inWin(p.date, f.cur)) get(p.key).cur += p.cents;
    else if (f.prev.some((w) => inWin(p.date, w))) get(p.key).base += p.cents / f.prev.length;
  }
  for (const v of out.values()) {
    v.base = Math.round(v.base);
    v.change = v.base > 0 ? (v.cur - v.base) / v.base : null;
  }
  return out;
}

/** The 4 Hermosa pages and their branch codes. */
export const PAGE_BRANCH: Record<string, string> = {
  "103117851723422": "QC_MAIN", "101404945363588": "FAIRVIEW", "112393681804031": "STA_MARIA", "257589974108824": "MARIKINA",
};

export type AdRow = { d: string; page: string; sp: number | string | null; m: number | string | null };
export type AdLine = { spend: number; chats: number };

/** Ad spend (with 12% VAT, in centavos) and chats started, per branch code, inside the window. */
export function adsByBranch(rows: AdRow[], w: Win): Map<string, AdLine> {
  const out = new Map<string, AdLine>();
  for (const r of rows) {
    const code = PAGE_BRANCH[r.page];
    if (!code || !inWin(r.d, w)) continue;
    const x = out.get(code) ?? { spend: 0, chats: 0 };
    x.spend += Number(r.sp ?? 0) * 100 * 1.12;
    x.chats += Number(r.m ?? 0);
    out.set(code, x);
  }
  for (const x of out.values()) x.spend = Math.round(x.spend);
  return out;
}

/** The ad window: the period's length, ending on the last day the ad feed has (never after `end`). */
export function adWindow(end: string, lastAdDay: string | null, p: Period): Win | null {
  if (!lastAdDay) return null;
  const to = lastAdDay < end ? lastAdDay : end;
  return { from: addDays(to, -(PERIODS[p].len - 1)), to };
}

export type BookingRow = { branch_id: string; booked_on: string; appointment_date: string; status: string };
export type Funnel = { booked: number; due: number; came: number };

/** Per branch: bookings logged in the window, visits due in the window, and how many of those came in. */
export function bookingFunnel(rows: BookingRow[], w: Win): Map<string, Funnel> {
  const out = new Map<string, Funnel>();
  const get = (k: string) => out.get(k) ?? (out.set(k, { booked: 0, due: 0, came: 0 }), out.get(k)!);
  for (const r of rows) {
    if (inWin(r.booked_on, w)) get(r.branch_id).booked++;
    if (inWin(r.appointment_date, w) && r.status !== "CANCELLED") {
      const f = get(r.branch_id);
      f.due++;
      if (r.status === "ARRIVED" || r.status === "DONE") f.came++;
    }
  }
  return out;
}

export const pct = (v: number | null) => (v === null || !Number.isFinite(v) ? "–" : `${v > 0 ? "+" : ""}${Math.round(v * 100)}%`);
/** "31% below" / "24% above" / "level with" its usual. */
export const vs = (v: number) => { const n = Math.abs(Math.round(v * 100)); return n === 0 ? "level with" : `${n}% ${v < 0 ? "below" : "above"}`; };
export const peso = (cents: number) => `₱${Math.round(cents / 100).toLocaleString("en-US")}`;

type Named<T> = T & { name: string };

/** Chart 1 note: the branch furthest below its usual, and the one furthest above. */
export function branchNote(rows: Named<Cmp>[], baseWords: string): string {
  const withBase = rows.filter((r) => r.change !== null);
  if (!withBase.length) return "Not enough earlier sales yet to compare against.";
  const low = withBase.reduce((a, b) => (b.change! < a.change! ? b : a));
  const high = withBase.reduce((a, b) => (b.change! > a.change! ? b : a));
  const parts = [`${low.name} is ${vs(low.change!)} its usual (${peso(low.cur)} vs ${peso(low.base)}, ${baseWords})`];
  if (high !== low) parts.push(`${high.name} is the strongest at ${pct(high.change)}`);
  const why = low.change! < 0 ? `${low.name} is the branch to help first: more leads, a promo on its page, or a check on staffing and follow-ups.` : "Every branch is at or above its usual.";
  return `${parts.join("; ")}. ${why}`;
}

/** Chart 2 note: where ₱1 of ads brings back the most and the least. */
export function returnNote(rows: Named<{ ratio: number | null; spend: number; sales: number }>[], floor: number): string {
  const r = rows.filter((x) => x.ratio !== null);
  if (!r.length) return "No ad spend in this period.";
  const best = r.reduce((a, b) => (b.ratio! > a.ratio! ? b : a));
  const worst = r.reduce((a, b) => (b.ratio! < a.ratio! ? b : a));
  const below = r.filter((x) => x.ratio! < floor).map((x) => x.name);
  const s = [`Each ₱1 of ads went with ₱${best.ratio!.toFixed(1)} in sales at ${best.name}`];
  if (worst !== best) s.push(`₱${worst.ratio!.toFixed(1)} at ${worst.name}`);
  const tail = below.length ? `${below.join(", ")} ${below.length === 1 ? "is" : "are"} under the ₱${floor.toFixed(1)} floor: move money from there before adding any.`
    : `All branches are above the ₱${floor.toFixed(1)} floor, so extra money is best added where the return is highest.`;
  return `${s.join(" and ")}. Sales here include walk-ins and returning clients, so this is a ranking, not ad-only sales. ${tail}`;
}

/** Chart 3 note: the weakest step (chats to bookings, or bookings to visits). */
export function funnelNote(rows: Named<Funnel & { chats: number }>[]): string {
  const conv = rows.filter((r) => r.chats >= 10).map((r) => ({ name: r.name, v: r.booked / r.chats }));
  const show = rows.filter((r) => r.due >= 5).map((r) => ({ name: r.name, v: r.came / r.due }));
  const s: string[] = [];
  if (conv.length) {
    const lo = conv.reduce((a, b) => (b.v < a.v ? b : a)), hi = conv.reduce((a, b) => (b.v > a.v ? b : a));
    s.push(`${lo.name} turns the fewest ad chats into bookings (${Math.round(lo.v * 100)}%, vs ${Math.round(hi.v * 100)}% at ${hi.name})`);
  }
  if (show.length) {
    const lo = show.reduce((a, b) => (b.v < a.v ? b : a));
    s.push(`${lo.name} has the most booked clients not coming in (${Math.round(lo.v * 100)}% came)`);
  }
  if (!s.length) return "Too few chats and bookings in this period to compare.";
  return `${s.join("; ")}. Few bookings per chat points to replies and follow-ups; few visits per booking points to reminders. More ad money won't fix either.`;
}

/** Chart 4 note: the biggest seller that is slipping, and the one rising fastest. */
export function serviceNote(rows: Named<Cmp>[]): string {
  if (!rows.length) return "No approved Service log entries in this period.";
  const top = rows[0];
  const slipping = rows.filter((r) => r.change !== null && r.change <= -0.1);
  const rising = rows.filter((r) => r.change !== null && r.change >= 0.1).sort((a, b) => b.change! - a.change!);
  const s = [`${top.name} leads with ${peso(top.cur)}`];
  if (slipping.length) s.push(`${slipping[0].name} is ${vs(slipping[0].change!)} usual`);
  if (rising.length) s.push(`${rising[0].name} is ${vs(rising[0].change!)} usual`);
  const push = slipping.length ? `Push ${slipping[0].name} this week (ads and page posts) before it slips further.`
    : rising.length ? `${rising[0].name} has momentum: give it the next ad or post.` : "No service moved more than 10% from usual.";
  return `${s.join("; ")}. ${push}`;
}

// ---------- v1.10.0 (CHRIS Dec 7, "Decision rail"): the week's 3 moves, shown in the left rail ----------

export type Tone = "bad" | "warn" | "good" | "neu";
export type Move = { key: "branch" | "ads" | "service"; label: string; title: string; detail: string; tone: Tone };

/** Move 1: the branch furthest below its usual (or "every branch at or above usual"). */
export function branchMove(rows: Named<Cmp>[]): Move {
  const m = { key: "branch" as const, label: "Branch to help" };
  const w = rows.filter((r) => r.change !== null);
  if (!w.length) return { ...m, title: "Not enough data yet", detail: "No earlier sales to compare against.", tone: "neu" };
  const low = w.reduce((a, b) => (b.change! < a.change! ? b : a));
  if (low.change! >= 0) {
    const high = w.reduce((a, b) => (b.change! > a.change! ? b : a));
    return { ...m, title: "Every branch is at or above usual", detail: `Strongest: ${high.name}, ${pct(high.change)}`, tone: "good" };
  }
  return { ...m, title: low.name, detail: `${peso(low.cur)} · ${vs(low.change!)} usual (${peso(low.base)})`, tone: low.change! <= -0.1 ? "bad" : "warn" };
}

/** Move 2: where the ad money goes. Under the floor: move it from the weakest to the strongest; else add where it works best. */
export function adsMove(rows: Named<{ ratio: number | null }>[], floor: number): Move {
  const m = { key: "ads" as const, label: "Ad money" };
  const r = rows.filter((x) => x.ratio !== null);
  if (!r.length) return { ...m, title: "No ad spend in this period", detail: "Nothing to move yet.", tone: "neu" };
  const best = r.reduce((a, b) => (b.ratio! > a.ratio! ? b : a));
  const below = r.filter((x) => x.ratio! < floor);
  const f = `₱${floor.toFixed(1)}`;
  if (below.length) {
    const worst = below.reduce((a, b) => (b.ratio! < a.ratio! ? b : a));
    return worst === best
      ? { ...m, title: `Cut ${worst.name}`, detail: `₱${worst.ratio!.toFixed(1)} in sales per ₱1 · under the ${f} floor`, tone: "warn" }
      : { ...m, title: `Move from ${worst.name} to ${best.name}`, detail: `₱${worst.ratio!.toFixed(1)} vs ₱${best.ratio!.toFixed(1)} in sales per ₱1 · floor ${f}`, tone: "warn" };
  }
  return { ...m, title: `Add to ${best.name}`, detail: `₱${best.ratio!.toFixed(1)} in sales per ₱1, the best · all above the ${f} floor`, tone: "good" };
}

/** Move 3: the biggest seller that is slipping 10%+ (rows sorted by sales), else the one rising fastest. */
export function serviceMove(rows: Named<Cmp>[]): Move {
  const m = { key: "service" as const, label: "Service to push" };
  if (!rows.length) return { ...m, title: "No approved entries yet", detail: "Nothing in the Service log for this period.", tone: "neu" };
  const slipping = rows.find((r) => r.change !== null && r.change <= -0.1);
  if (slipping) return { ...m, title: slipping.name, detail: `${peso(slipping.cur)} · ${vs(slipping.change!)} usual`, tone: "bad" };
  const rising = rows.filter((r) => r.change !== null && r.change >= 0.1).sort((a, b) => b.change! - a.change!)[0];
  if (rising) return { ...m, title: rising.name, detail: `${peso(rising.cur)} · ${vs(rising.change!)} usual: give it the next ad or post`, tone: "good" };
  return { ...m, title: "No big movers", detail: "No service moved more than 10% from usual.", tone: "neu" };
}

/**
 * A chart note split into its first sentence (shown) and the rest (behind "More"). Decimals like "₱7.6" and short forms
 * like "Sta. Maria" never split.
 */
export function splitNote(note: string): [string, string] {
  const i = note.search(/(?<!\b(?:Sta|St|Dr|Mr|Mrs|Ms|No))\.\s/);
  return i < 0 ? [note, ""] : [note.slice(0, i + 1), note.slice(i + 2).trim()];
}
