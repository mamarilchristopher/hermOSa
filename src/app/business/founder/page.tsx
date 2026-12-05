import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { Tabs } from "@/components/Controls";
import { manilaToday } from "@/lib/dates";
import { addDays, sortBranches } from "@/lib/insights";
import { loadApprovedTotals, mergeApprovedSales } from "@/lib/approvedSales";
import { centsOfCell } from "@/lib/business";
import { ROAS_FLOOR } from "@/lib/ads";
import type { StatusDay } from "@/lib/homeGlance";
import {
  PERIODS, adWindow, adsByBranch, bookingFunnel, branchNote, compare, frames, funnelNote, returnNote, serviceNote,
  type AdRow, type BookingRow, type Period, type Pt, type Win,
} from "@/lib/founder";
import { every } from "../load";
import { CompareRows, FunnelRows, ReturnRows } from "./Charts";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (d: string) => `${MO[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;
const span = (w: Win) => `${md(w.from)} – ${md(w.to)}`;

/**
 * Founder dashboard (CHRIS Dec 5): owners only. One weekly call: where the ad money goes, which branch needs help and
 * which service to push. Exactly four charts, each with what it shows and why it matters. Only stored numbers.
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
    supabase.from("services").select("id, name"),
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

  // 4. Services (approved entries), for all branches or the branch picked in chart 1.
  const names = new Map(((svc ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name]));
  const svcPts: Pt[] = logs.filter((l) => !only || l.branch_id === only.id).map((l) => ({ key: l.service_id, date: l.service_date, cents: Number(l.amount_paid_cents) }));
  const sc = compare(svcPts, f);
  const svcRows = [...sc.entries()].map(([k, v]) => ({ key: k, name: names.get(k) ?? "Service", ...v }))
    .filter((r) => r.cur > 0 || r.base > 0).sort((a, b) => b.cur - a.cur || b.base - a.base).slice(0, 8);

  const P = PERIODS[period];
  return (
    <>
      <TopBar access={access} />
      <main className="business founder">
        <div className="biz-head"><h1>Founder</h1><span className="muted">{P.label} ({span(f.cur)}) vs {P.base} · only owners see this</span></div>
        <div className="fd-controls">
          <Tabs label="Period" tabs={[{ href: href("week", sp.b), label: "Week", on: period === "week" }, { href: href("month", sp.b), label: "4 weeks", on: period === "month" }]} />
        </div>
        {!s.ok && <div className="notice error">Sales figures couldn&apos;t load. Try again in a moment.</div>}

        <div className="fd-grid">
          <section className="card fd-card">
            <h2>1 · Which branch needs help <small>sales vs usual</small></h2>
            <CompareRows rows={branchRows} empty="No sales yet." />
            <p className="fd-note">{branchNote(branchRows, P.base)} <span className="muted">Bar = {P.label.toLowerCase()}, tick = usual. Tap a branch to see its services in chart 4.</span></p>
          </section>

          <section className="card fd-card">
            <h2>2 · Where ad money works <small>sales per ₱1 of ads</small></h2>
            {aw ? <ReturnRows rows={returnRows} floor={ROAS_FLOOR} /> : <p className="muted small">No ad numbers yet: the daily Meta feed isn&apos;t connected.</p>}
            {aw && <p className="fd-note">{returnNote(returnRows, ROAS_FLOOR)} <span className="muted">{span(aw)}{stale ? ` (the Meta feed's latest day; sales for the same days)` : ""}.</span></p>}
          </section>

          <section className="card fd-card">
            <h2>3 · More ads, or better follow-up? <small>ad chats → bookings → came in</small></h2>
            {aw ? <FunnelRows rows={funnelRows} /> : <p className="muted small">No ad numbers yet: the daily Meta feed isn&apos;t connected.</p>}
            {aw && <p className="fd-note">{funnelNote(funnelRows)} <span className="muted">{span(aw)}. Bookings count every source, not only ads.</span></p>}
          </section>

          <section className="card fd-card">
            <h2>4 · Which service to push <small>{only ? only.name : "all branches"} · top 8</small></h2>
            <CompareRows rows={svcRows} empty="No approved Service log entries in this period." />
            <p className="fd-note">{serviceNote(svcRows)} <span className="muted">Approved Service log entries only.{only ? <> <a href={href(period)}>Show all branches</a></> : null}</span></p>
          </section>
        </div>
      </main>
    </>
  );
}
