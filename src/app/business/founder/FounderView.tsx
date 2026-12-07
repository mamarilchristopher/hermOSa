import Link from "next/link";
import { Tabs } from "@/components/Controls";
import { ThemeToggle } from "@/components/ThemeToggle";
import { IconArrowRight, IconChat, IconHome, IconMegaphone, IconSparkle } from "@/components/Icons";
import { ROAS_FLOOR } from "@/lib/ads";
import {
  PERIODS, adsMove, branchMove, branchNote, funnelNote, peso, returnNote, serviceMove, serviceNote, splitNote,
  type Cmp, type Funnel, type Move, type Period, type Win,
} from "@/lib/founder";
import { CompareRows, FunnelSteps, ReturnRows, arrow } from "./Charts";
import { MenuButton } from "@/components/MenuButton";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (d: string) => `${MO[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;
const span = (w: Win) => `${md(w.from)} – ${md(w.to)}`;

type Row = Cmp & { key: string; name: string };
export type FounderData = {
  period: Period; f: { cur: Win; prev: Win[] }; aw: Win | null; stale: boolean; sOk: boolean;
  clinics: { id: string; code: string; name: string }[]; only?: { id: string; code: string; name: string };
  branchRows: (Row & { href: string; on: boolean })[]; svcRows: Row[];
  returnRows: { key: string; name: string; spend: number; sales: number; ratio: number | null }[];
  funnelRows: (Funnel & { key: string; name: string; chats: number; perChat: number | null })[];
  href: (p: Period, b?: string) => string;
};

/**
 * v1.10.0 (CHRIS Dec 7, option C "Decision rail"): the Founder page itself. The side menu hides behind a Menu button;
 * the week's 3 moves sit in a left rail, a strip of totals and the four charts fill the rest (one laptop screen).
 * Separate from page.tsx (which loads the figures) so previews render the real layout with demo numbers.
 */
export function FounderView({ period, f, aw, stale, sOk, clinics, only, branchRows, svcRows, returnRows, funnelRows, href }: FounderData) {
  const sp = { b: only?.code };
  const P = PERIODS[period];
  // The rail: total sales vs usual, and the 3 moves (the same rules as the chart notes).
  const totCur = branchRows.reduce((a, r) => a + r.cur, 0), totBase = branchRows.reduce((a, r) => a + r.base, 0);
  const totChg = totBase > 0 ? (totCur - totBase) / totBase : null;
  const low = branchRows.filter((r) => r.change !== null && r.change < 0).sort((a, b) => a.change! - b.change!)[0];
  const lowCode = low ? clinics.find((b) => b.id === low.key)?.code : undefined;
  const moves: { m: Move; link?: { href: string; label: string } }[] = [
    { m: branchMove(branchRows), link: lowCode ? { href: href(period, lowCode), label: "Show its services" } : undefined },
    ...(aw ? [{ m: adsMove(returnRows, ROAS_FLOOR), link: { href: "/business/ads/advisor", label: "Open Ad advisor" } }] : []),
    { m: serviceMove(svcRows), link: { href: "/business/ads", label: "Open Ads" } },
  ];
  // The strip: totals of charts 2 and 3 (the ad window).
  const adSpend = returnRows.reduce((a, r) => a + r.spend, 0), adSales = returnRows.reduce((a, r) => a + r.sales, 0);
  const chats = funnelRows.reduce((a, r) => a + r.chats, 0), booked = funnelRows.reduce((a, r) => a + r.booked, 0);
  const due = funnelRows.reduce((a, r) => a + r.due, 0), came = funnelRows.reduce((a, r) => a + r.came, 0);
  const share = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "–");
  const ratio = adSpend > 0 ? adSales / adSpend : null;
  const noFeed = "Meta feed not connected";
  const strip = [
    { label: "Sales per ₱1 of ads", value: ratio === null ? "–" : `₱${ratio.toFixed(1)}`, sub: aw ? `floor ₱${ROAS_FLOOR.toFixed(1)} · spend ${peso(adSpend)}*` : noFeed, bad: ratio !== null && ratio < ROAS_FLOOR },
    { label: "Ad chats", value: aw ? chats.toLocaleString("en-US") : "–", sub: aw ? (chats > 0 ? `${peso(Math.round(adSpend / chats))}* each` : "no chats") : noFeed },
    { label: "Booked from chats", value: aw ? share(booked, chats) : "–", sub: aw ? `${booked} bookings logged` : noFeed },
    { label: "Came in", value: aw ? share(came, due) : "–", sub: aw ? `${came} of ${due} due` : noFeed },
  ];
  const note = (text: string) => {
    const [head, rest] = splitNote(text);
    return <div className="fd-note">{head}{rest && <details><summary>More</summary><p>{rest}</p></details>}</div>;
  };
  const chgTone = (v: number | null) => (v === null ? "neu" : v <= -0.1 ? "bad" : v >= 0.1 ? "good" : "neu");

  return (
    <main className="fd2">
        <header className="fd-top">
          <div className="fd-top-l">
            <MenuButton />
            <Link href="/business/founder" className="fd-mark" aria-label="Home">
              <img className="logo-light" src="/hermosa-logo-transparent.png" alt="" />
              <img className="logo-dark" src="/hermosa-logo-dark.png" alt="" />
            </Link>
            <div className="fd-title"><h1>Founder</h1><span>{P.label} · {span(f.cur)} vs usual · only owners see this</span></div>
          </div>
          <div className="fd-top-m">
            <Tabs label="Period" tabs={[{ href: href("week", sp.b), label: "Week", on: period === "week" }, { href: href("month", sp.b), label: "4 weeks", on: period === "month" }]} />
          </div>
          <div className="fd-top-r">
            <Tabs label="Branch for the services chart" tabs={[{ href: href(period), label: "All", on: !only }, ...clinics.map((b) => ({ href: href(period, b.code), label: b.name, on: only?.id === b.id }))]} />
            <ThemeToggle />
          </div>
        </header>
        {!sOk && <div className="notice error">Sales figures couldn&apos;t load. Try again in a moment.</div>}

        <div className="fd-body">
          <aside className="card fd-rail" aria-label="This week's call">
            <div className="fd-rail-top">
              <small>{period === "week" ? "This week's call" : "This month's call"}</small>
              <strong className="fd-big">{peso(totCur)}</strong>
              <div className="fd-chips"><span className={`fd-chg ${chgTone(totChg)}`}>{arrow(totChg)}</span><span className="fd-pill">sales · usual {peso(totBase)}</span></div>
            </div>
            {moves.map(({ m, link }, i) => (
              <div key={m.key} className={`fd-move ${m.tone}`}>
                <span className="fd-num">{i + 1}</span>
                <div>
                  <small>{m.label}</small>
                  <b>{m.title}</b>
                  <span>{m.detail}</span>
                  {link && m.tone !== "neu" && <Link className="fd-go" href={link.href}>{link.label} <IconArrowRight size={14} /></Link>}
                </div>
              </div>
            ))}
            {!aw && <p className="fd-rail-foot muted small">Ad money: no ad numbers yet, the daily Meta feed isn&apos;t connected.</p>}
          </aside>

          <div className="fd-right">
            <section className="card fd-strip" aria-label="Totals">
              {strip.map((x) => <div key={x.label}><small>{x.label}</small><b className={x.bad ? "bad" : undefined}>{x.value}</b><span>{x.sub}</span></div>)}
              {aw && <p className="fd-strip-foot">Ad numbers {span(aw)}{stale ? " (the Meta feed's latest days; sales for the same days)" : ""} · * ad spend with VAT</p>}
            </section>

            <div className="fd-grid">
              <section className="card fd-card">
                <div className="fd-card-h"><h2><IconHome size={18} /> Which branch needs help</h2><span>bar = {P.label.toLowerCase()} · tick = usual</span></div>
                <CompareRows rows={branchRows} empty="No sales yet." />
                {note(branchNote(branchRows, P.base))}
              </section>

              <section className="card fd-card">
                <div className="fd-card-h"><h2><IconMegaphone size={18} /> Where ad money works</h2><span>sales per ₱1 of ads · red = ₱{ROAS_FLOOR.toFixed(1)} floor</span></div>
                {aw ? <ReturnRows rows={returnRows} floor={ROAS_FLOOR} /> : <p className="muted small">No ad numbers yet: the daily Meta feed isn&apos;t connected.</p>}
                {aw && note(returnNote(returnRows, ROAS_FLOOR))}
              </section>

              <section className="card fd-card">
                <div className="fd-card-h"><h2><IconChat size={18} /> More ads, or better follow-up?</h2><span>chats → booked → came in</span></div>
                {aw ? <FunnelSteps rows={funnelRows.map((r) => ({ ...r, on: only?.id === r.key }))} /> : <p className="muted small">No ad numbers yet: the daily Meta feed isn&apos;t connected.</p>}
                {aw && note(funnelNote(funnelRows) + " Bookings count every source, not only ads.")}
              </section>

              <section className="card fd-card">
                <div className="fd-card-h"><h2><IconSparkle size={18} /> Which service to push</h2><span>{only ? only.name : "all branches"} · top 6</span></div>
                <CompareRows rows={svcRows} empty="No approved Service log entries in this period." />
                {note(serviceNote(svcRows))}
              </section>
            </div>
          </div>
        </div>
    </main>
  );
}

