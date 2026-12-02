// Expenses › All entries (CHRIS Dec 2, option A). One markup for PC and phone: on PC each entry is a row of columns
// (time, what, branch, entered by, receipt, amount, total so far); on phones the same row stacks into two lines.
// Server-safe: the Live pill and the add form are the only client parts. Receipts open in the in-app photo viewer.
import { V1_LABEL } from "@/lib/v1";
import Link from "next/link";
import { AddPanel, ControlBar, Stat, Stats, Tabs } from "@/components/Controls";
import { IconReceipt } from "@/components/Icons";
import { centsToPhp } from "@/lib/csv";
import { dayLabel } from "@/lib/homeGlance";
import { addDays, manilaDay, type By, type Log, type LogDay } from "@/lib/expenseLog";
import { ExpenseForm, type BranchOpt, type CatOpt } from "../Forms";
import { ExpenseViews } from "../Switch";
import { LiveRefresh } from "./Live";

const php = (c: number) => centsToPhp(c).replace(/\.00$/, "");
const OPEN_DAYS = 3; // the newest days open; earlier ones fold into one line each (tap to open)

export function AllEntriesView(p: {
  by: By; days: number; today: string; asOf: string; scope: string; tabs: { key: string; label: string }[]; log: Log;
  receipts: Record<string, { path: string; url?: string }[]>; canManage: boolean; org: string; cats: CatOpt[]; branches: BranchOpt[];
  ok?: string; err?: string;
}) {
  const { by, log, today } = p;
  const q = (o: { branch?: string; by?: By; days?: number }) => {
    const s = new URLSearchParams();
    const b = o.branch ?? p.scope, v = o.by ?? by, d = o.days ?? p.days;
    if (b) s.set("branch", b);
    if (v === "spent") s.set("by", "spent");
    if (d !== 14) s.set("days", String(d));
    const t = s.toString();
    return `/business/expenses/all${t ? `?${t}` : ""}`;
  };
  const yesterday = addDays(today, -1);
  const dayName = (d: string) => (d === today ? `Today, ${dayLabel(d)}` : d === yesterday ? `Yesterday, ${dayLabel(d)}` : dayLabel(d));
  const short = (d: string) => dayLabel(d).split(", ")[1];
  const entryWord = (n: number) => `${n} entr${n === 1 ? "y" : "ies"}`;
  const sinceLabel = log.since ? `since ${short(log.since)}` : "nothing yet";

  const day = (d: LogDay, open: boolean) => (
    <details key={d.day} className="xl-day" open={open || undefined}>
      <summary className="xl-dayhead">
        <span><strong>{dayName(d.day)}</strong> <span className="small muted xl-count"><span className="xl-dot">· </span>{entryWord(d.rows.length)}</span></span>
        <span className="num">{php(d.cents)}</span>
      </summary>
      <ul className="xl-rows">
        {d.rows.map((r) => (
          <li key={r.key} className={`xl-row${r.auto ? " auto" : ""}`}>
            <span className="xl-time small muted">{r.time ?? "auto"}</span>
            <span className="xl-what">
              <strong>{r.text}{r.auto && <span className="exp-tag">auto</span>}</strong>
              <span className="small muted">{r.category}{by === "recorded" && r.spentOn !== r.day ? ` · spent ${short(r.spentOn)}` : ""}{by === "spent" && !r.auto && manilaDay(r.at) !== r.day ? ` · entered ${short(manilaDay(r.at))}` : ""}</span>
              <span className="xl-meta small muted">{[r.time, r.branch, r.by].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="xl-branch small">{r.branch}</span>
            <span className="xl-by small">{r.by}{r.via && <span className="muted"><br />{r.via}</span>}</span>
            <span className="xl-rc">
              {r.auto ? <Link className="small" href={r.auto === "PAYROLL" ? "/payroll" : "/business/ads"}>{r.auto === "PAYROLL" ? "Payroll →" : "Ads →"}</Link>
                : (p.receipts[r.key] ?? []).filter((x) => x.url).map((x, i) => (
                  <a key={x.path} className="small exp-receipt" href={x.url} {...(x.path.endsWith(".pdf") ? { target: "_blank", rel: "noreferrer", "data-newtab": "" } : {})}>
                    <IconReceipt className="ic-lead" />{i === 0 ? "Receipt" : i + 1}
                  </a>
                ))}
            </span>
            <span className="xl-amt num">{php(r.cents)}</span>
            <span className="xl-run small muted num" title="Total of everything up to and including this entry">{php(r.soFar)}</span>
          </li>
        ))}
      </ul>
    </details>
  );

  return (
    <main>
      <div className="title-row tdy-title">
        <h1>Expenses</h1>
        <div className="xr-actions">
          <Link className="button secondary small" href={`/business/expenses/report${p.scope ? `?branch=${p.scope}` : ""}`}>Expense report</Link>
        </div>
      </div>
      <p className="muted small">Every expense up to now, newest first. Group by the day it was spent or the day it was entered.</p>
      <ExpenseViews on="all" branch={p.scope} />
      {p.ok && <div className="notice ok">{p.ok}</div>}
      {p.err && <div className="notice error">{p.err}</div>}

      <ControlBar>
        <Tabs tabs={p.tabs.map((t) => ({ href: q({ branch: t.key }), label: t.label, on: t.key === p.scope }))} />
        <div className="xl-by-pick">
          <span className="small muted">Group by</span>
          <div className="segmented" role="tablist" aria-label="Group by">
            <Link href={q({ by: "recorded" })} role="tab" aria-selected={by === "recorded"} className={by === "recorded" ? "on" : ""}>Date entered</Link>
            <Link href={q({ by: "spent" })} role="tab" aria-selected={by === "spent"} className={by === "spent" ? "on" : ""}>Date of expense</Link>
          </div>
        </div>
      </ControlBar>

      <LiveRefresh asOf={p.asOf} />

      {p.canManage && (
        <AddPanel title="Add expense" hint="Scan a receipt or screenshot, or type it" id="add">
          <ExpenseForm org={p.org} cats={p.cats} branches={p.branches} month={today.slice(0, 7)} today={today} view="all"
            scope={p.scope} prefill={{ branch_id: p.scope === "company" ? null : p.scope ? p.branches.find((b) => b.code === p.scope)?.id : undefined }} />
        </AddPanel>
      )}

      <div className="xl-stats"><Stats>
        <Stat hero label={by === "recorded" ? "Entered today" : "Spent today"} value={php(log.today)} note={<span className="muted">{entryWord(log.todayCount)}</span>} />
        <Stat label="This week" value={php(log.week)} note={<span className="muted">since Mon {short(log.weekFrom)}</span>} />
        <Stat label={`${new Date(`${today}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" })} so far`} value={php(log.month)} />
        <Stat label="Since v1" value={php(log.sinceV1)} note={<span className="muted">from {V1_LABEL.replace(", 2026", "")} · all time {php(log.total)} {sinceLabel}</span>} />
      </Stats></div>

      <div className="card xl-card">
        <div className="xl-cols small muted" aria-hidden>
          <span>Time</span><span>What</span><span>Branch</span><span>Entered by</span><span /><span className="r">Amount</span><span className="r">Total so far</span>
        </div>
        {log.days.length === 0 ? <p className="muted" style={{ margin: "8px 4px" }}>No expenses in the last {p.days} days.</p>
          : log.days.map((d, i) => day(d, i < OPEN_DAYS))}
        {log.older.days > 0 && (
          <Link className="xl-more" href={q({ days: Math.min(400, p.days + 14) })} scroll={false}>
            <span>Show 14 earlier days</span>
            <span className="small">{log.older.days} more day{log.older.days === 1 ? "" : "s"} · {php(log.older.cents)} →</span>
          </Link>
        )}
        <p className="small muted xl-foot">* with 12% VAT · auto = filled by the app (salaries from final payroll cutoffs, Meta ads from Windsor){log.adsThrough ? `, ads through ${short(log.adsThrough)}` : ""} · total so far = everything up to and including that line</p>
      </div>
    </main>
  );
}
