import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { manilaToday } from "@/lib/dates";
import { addDays, sortBranches } from "@/lib/insights";
import { loadApprovedTotals, mergeApprovedSales } from "@/lib/approvedSales";
import { centsOfCell } from "@/lib/business";
import type { StatusDay } from "@/lib/homeGlance";
import {
  adWindow, adsByBranch, bookingFunnel, compare, frames,
  type AdRow, type BookingRow, type Period, type Pt, type Win,
} from "@/lib/founder";
import { every } from "../load";
import { FounderView } from "./FounderView";
import { withoutMeds, type SvcLite } from "@/lib/meds";

/**
 * Founder dashboard (CHRIS Dec 5): owners only. One weekly call: where the ad money goes, which branch needs help and
 * which service to push. Exactly four charts, each with what it shows and why it matters. Only stored numbers.
 * v1.10.0 (CHRIS Dec 7, option C "Decision rail"): the side menu hides behind a Menu button; the week's 3 moves sit in a
 * left rail, a strip of totals and the four charts fill the rest (one laptop screen, no scrolling).
 */
export default async function Founder({ searchParams }: { searchParams: Promise<{ p?: string; b?: string }> }) {
  const { supabase, access, branches } = await requireAccess();
  if (!access.grants.some((g) => g.role === "OWNER" && g.branch_id === null)) redirect("/business");
  preloadTopBar(access);
  const sp = await searchParams;
  const period: Period = sp.p === "month" ? "month" : "week";
  const today = manilaToday();
  const end = addDays(today, -1); // full days only
  const f = frames(end, period);
  const from = f.prev[f.prev.length - 1].from;
  const clinics = sortBranches(branches.filter((b) => b.kind === "CLINIC"));
  const only = clinics.find((b) => b.code === sp.b);

  const approvedP = loadApprovedTotals(supabase, end);
  const [{ data: st }, { data: ads }, bookings, logs, { data: svc }] = await Promise.all([
    // From 150 days back: the ad window can end on the Meta feed's last day (up to 120 days back), and sales must cover it.
    supabase.rpc("daily_sales_status", { p_start: addDays(today, -150), p_end: end }),
    supabase.rpc("ads_feed_rows", { p_from: addDays(today, -120) }),
    every<BookingRow>((a, b) => supabase.from("bookings").select("branch_id, booked_on, appointment_date, status")
      .or(`booked_on.gte.${addDays(today, -150)},appointment_date.gte.${addDays(today, -150)}`).lte("appointment_date", addDays(today, 365)).order("id").range(a, b)),
    every<{ branch_id: string; service_date: string; service_id: string; amount_paid_cents: number }>((a, b) => supabase.from("service_logs")
      .select("branch_id, service_date, service_id, amount_paid_cents").eq("state", "APPROVED").gte("service_date", from).lte("service_date", end).order("id").range(a, b)),
    supabase.from("services").select("id, name, is_meds"),
  ]);
  const s = (st ?? { ok: false }) as { ok: boolean; days?: StatusDay[] };
  const href = (p: Period, b?: string) => `/business/founder?p=${p}${b ? `&b=${b}` : ""}`;

  // 1. Branch sales vs usual (the same daily figures as Home and Business: approved Service log totals from Nov 25).
  const days = s.ok ? mergeApprovedSales(s.days ?? [], end, await approvedP) : [];
  const salePts: Pt[] = days.flatMap((r) => { const c = centsOfCell(r); return c === null ? [] : [{ key: r[0], date: r[1], cents: c }]; });
  const bc = compare(salePts, f);
  const branchRows = clinics.map((b) => ({ key: b.id, name: b.name, ...(bc.get(b.id) ?? { cur: 0, base: 0, change: null }), href: href(period, b.code), on: only?.id === b.id }));

  // 2 + 3. Ads: the same length of time, ending on the last day the Meta feed has.
  const feed = (ads ?? { ok: false }) as { ok: boolean; last_date?: string | null; rows?: AdRow[] };
  const aw = feed.ok ? adWindow(end, feed.last_date ?? null, period) : null;
  const adLines = aw ? adsByBranch(feed.rows ?? [], aw) : new Map();
  const salesIn = (id: string, w: Win) => salePts.filter((p) => p.key === id && p.date >= w.from && p.date <= w.to).reduce((a, p) => a + p.cents, 0);
  const returnRows = aw ? clinics.map((b) => {
    const l = adLines.get(b.code) ?? { spend: 0, chats: 0 };
    const sales = salesIn(b.id, aw);
    return { key: b.id, name: b.name, spend: l.spend, sales, ratio: l.spend > 0 ? sales / l.spend : null };
  }) : [];
  const fun = aw ? bookingFunnel(bookings, aw) : new Map();
  const funnelRows = aw ? clinics.map((b) => {
    const l = adLines.get(b.code) ?? { spend: 0, chats: 0 };
    const x = fun.get(b.id) ?? { booked: 0, due: 0, came: 0 };
    return { key: b.id, name: b.name, chats: l.chats, ...x, perChat: l.chats > 0 ? Math.round(l.spend / l.chats) : null };
  }) : [];
  const stale = aw && aw.to < end;

  // 4. Services (approved entries, meds left out: src/lib/meds.ts), for all branches or the branch picked in chart 1.
  const names = new Map(((svc ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name]));
  const svcPts: Pt[] = withoutMeds(logs, svc as SvcLite[] | null).filter((l) => !only || l.branch_id === only.id).map((l) => ({ key: l.service_id, date: l.service_date, cents: Number(l.amount_paid_cents) }));
  const sc = compare(svcPts, f);
  const svcRows = [...sc.entries()].map(([k, v]) => ({ key: k, name: names.get(k) ?? "Service", ...v }))
    .filter((r) => r.cur > 0 || r.base > 0).sort((a, b) => b.cur - a.cur || b.base - a.base).slice(0, 6);
  return (
    <>
      <TopBar access={access} />
      <FounderView period={period} f={f} aw={aw} stale={!!stale} sOk={s.ok} clinics={clinics} only={only} branchRows={branchRows}
        svcRows={svcRows} returnRows={returnRows} funnelRows={funnelRows} href={href} />
    </>
  );
}
