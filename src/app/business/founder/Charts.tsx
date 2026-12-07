import Link from "next/link";
import { peso, pct } from "../../../lib/founder";

/** "▲ 7%" / "▼ 31%" / "–" (v1.10.0 chips). */
export const arrow = (v: number | null) => (v === null || !Number.isFinite(v) ? "–" : `${v > 0 ? "▲ " : v < 0 ? "▼ " : ""}${Math.abs(Math.round(v * 100))}%`);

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
              <i className={`growx${tone === "bad" ? " low" : ""}`} style={{ width: `${(r.cur / mx) * 100}%` }} />
              {r.base > 0 && <b className="fd-tick" style={{ left: `${(r.base / mx) * 100}%` }} aria-hidden />}
            </span>
            <span className="fd-val">{peso(r.cur)}</span>
            <span className={`fd-chg ${tone}`}>{arrow(r.change)}</span>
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
          <span className="fd-spend">{peso(r.spend)}*</span>
        </div>
      ))}
    </div>
  );
}

/** Ad chats → % booked → % came in, per branch, as three steps (v1.10.0). Red = the weak step (under 20% booked, under 75% came). */
export function FunnelSteps({ rows }: { rows: { key: string; name: string; chats: number; booked: number; due: number; came: number; perChat: number | null; on?: boolean }[] }) {
  const p = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);
  return (
    <div className="fd-steps">
      {rows.map((r) => {
        const bk = p(r.booked, r.chats), cm = p(r.came, r.due);
        return (
          <div key={r.key} className={`fd-step-row${r.on ? " on" : ""}`} title={`${r.name}: ${r.chats} ad chats${r.perChat !== null ? ` at ${peso(r.perChat)}* each` : ""}, ${r.booked} bookings logged, ${r.came} of ${r.due} due came in`}>
            <span className="fd-name">{r.name}</span>
            <span className="fd-step"><b>{r.chats.toLocaleString("en-US")}</b><small>ad chats</small></span>
            <span className="fd-arrow" aria-hidden>→</span>
            <span className={`fd-step${bk !== null && r.chats >= 10 && bk < 20 ? " bad" : ""}`}><b>{bk === null ? "–" : `${bk}%`}</b><small>{r.booked} booked</small></span>
            <span className="fd-arrow" aria-hidden>→</span>
            <span className={`fd-step${cm !== null && r.due >= 5 && cm < 75 ? " bad" : ""}`}><b>{cm === null ? "–" : `${cm}%`}</b><small>{r.came} of {r.due} came</small></span>
          </div>
        );
      })}
    </div>
  );
}
