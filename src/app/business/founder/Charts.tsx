import Link from "next/link";
import { peso, pct } from "../../../lib/founder";

/** Bars for the current period with a dark tick at "usual" and the change beside it (hover shows the exact pesos). */
export function CompareRows({ rows, empty }: {
  rows: { key: string; name: string; cur: number; base: number; change: number | null; href?: string; on?: boolean }[]; empty: string;
}) {
  if (!rows.length) return <p className="muted small">{empty}</p>;
  const mx = Math.max(1, ...rows.flatMap((r) => [r.cur, r.base])) * 1.04;
  return (
    <div className="fd-rows">
      {rows.map((r) => {
        const tone = r.change === null ? "neu" : r.change <= -0.1 ? "bad" : r.change >= 0.1 ? "good" : "neu";
        const name = r.href ? <Link href={r.href}>{r.name}</Link> : r.name;
        return (
          <div key={r.key} className={`fd-row${r.on ? " on" : ""}`} title={`${r.name}: ${peso(r.cur)} · usual ${peso(r.base)} (${pct(r.change)})`}>
            <span className="fd-name">{name}</span>
            <span className="fd-track">
              <i className="growx" style={{ width: `${(r.cur / mx) * 100}%` }} />
              {r.base > 0 && <b className="fd-tick" style={{ left: `${(r.base / mx) * 100}%` }} aria-hidden />}
            </span>
            <span className="fd-val">{peso(r.cur)}</span>
            <span className={`fd-chg ${tone}`}>{pct(r.change)}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Sales per ₱1 of ad spend per branch, with the floor marked. */
export function ReturnRows({ rows, floor }: { rows: { key: string; name: string; ratio: number | null; spend: number; sales: number }[]; floor: number }) {
  const mx = Math.max(floor * 1.4, ...rows.map((r) => r.ratio ?? 0)) * 1.04;
  return (
    <div className="fd-rows">
      {rows.map((r) => (
        <div key={r.key} className="fd-row" title={`${r.name}: sales ${peso(r.sales)} ÷ ad spend ${peso(r.spend)}*`}>
          <span className="fd-name">{r.name}</span>
          <span className="fd-track">
            {r.ratio !== null && <i className={`growx${r.ratio < floor ? " low" : ""}`} style={{ width: `${(r.ratio / mx) * 100}%` }} />}
            <b className="fd-floor" style={{ left: `${(floor / mx) * 100}%` }} aria-hidden />
          </span>
          <span className="fd-val">{r.ratio === null ? "no ads" : `₱${r.ratio.toFixed(1)}`}</span>
          <span className="fd-chg neu">{peso(r.spend)}*</span>
        </div>
      ))}
      <p className="fd-legend small muted"><b className="fd-floor-key" aria-hidden /> ₱{floor.toFixed(1)} floor · * ad spend with VAT</p>
    </div>
  );
}

/** Ad chats → bookings logged → visits that came in, per branch, as three bars on one scale. */
export function FunnelRows({ rows }: { rows: { key: string; name: string; chats: number; booked: number; due: number; came: number; perChat: number | null }[] }) {
  const mx = Math.max(1, ...rows.flatMap((r) => [r.chats, r.booked, r.due]));
  const bar = (n: number, cls: string, label: string) => (
    <span className="fd-fun">
      <span className="fd-track"><i className={`growx ${cls}`} style={{ width: `${(n / mx) * 100}%` }} /></span>
      <span className="fd-fun-n">{n.toLocaleString("en-US")} {label}</span>
    </span>
  );
  return (
    <div className="fd-funnel">
      {rows.map((r) => (
        <div key={r.key} className="fd-fun-branch" title={`${r.name}: ${r.chats} ad chats${r.perChat !== null ? ` at ${peso(r.perChat)}* each` : ""}, ${r.booked} bookings logged, ${r.came} of ${r.due} due came in`}>
          <span className="fd-name">{r.name}</span>
          <div className="fd-fun-bars">
            {bar(r.chats, "c1", `ad chats${r.perChat !== null ? ` · ${peso(r.perChat)}* each` : ""}`)}
            {bar(r.booked, "c2", `booked${r.chats > 0 ? ` · ${Math.round((r.booked / r.chats) * 100)}% of chats` : ""}`)}
            {bar(r.came, "c3", `came in of ${r.due} due${r.due > 0 ? ` · ${Math.round((r.came / r.due) * 100)}%` : ""}`)}
          </div>
        </div>
      ))}
    </div>
  );
}
