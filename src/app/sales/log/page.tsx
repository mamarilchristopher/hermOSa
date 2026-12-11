import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { PeriodNav, Tabs } from "@/components/Controls";
import { manilaToday } from "@/lib/dates";
import { addMonths, monthEnd, monthLabel, sortBranches } from "@/lib/insights";
import { dayLabel, SERVICE_LOG_FROM } from "@/lib/homeGlance";
import { every } from "../../business/load";
import { groupByDay, peso, type LogRow } from "./group";
import { isClosed } from "@/lib/backjobs";
import { ServiceFilter, type SvcOpt } from "./ServiceFilter";

/**
 * Sales log (CHRIS Dec 7): the Service log entries behind Daily sales, inside the Sales tab, grouped by date of service.
 * Approved entries make each day's total (the same figure as Daily sales); entries waiting for sign-off are marked and
 * counted apart. Management only. Each entry opens in the Service log.
 */
export default async function SalesLog({ searchParams }: { searchParams: Promise<{ month?: string; b?: string; s?: string }> }) {
  const { supabase, access, branches } = await requireAccess();
  if (!access.grants.some((g) => ["OWNER", "FINANCE", "MANAGER", "AUDITOR"].includes(g.role))) redirect("/me");
  preloadTopBar(access);
  const sp = await searchParams;
  const today = manilaToday();
  const thisMonth = today.slice(0, 7);
  const ym = /^\d{4}-\d{2}$/.test(sp.month ?? "") && sp.month! <= thisMonth ? sp.month! : thisMonth;
  const start = `${ym}-01` < SERVICE_LOG_FROM ? SERVICE_LOG_FROM : `${ym}-01`;
  const end = ym === thisMonth ? today : monthEnd(`${ym}-01`);
  const clinics = sortBranches(branches.filter((b) => b.kind === "CLINIC" && b.active !== false));
  const only = clinics.find((b) => b.code === sp.b);
  // v1.17.0 (CHRIS Dec 11): ?s=<service id>,<service id> keeps only those services; month, branch and day totals follow.
  const picked = [...new Set((sp.s ?? "").split(",").filter((x) => /^[0-9a-f-]{36}$/.test(x)))].slice(0, 60);
  const sq = picked.length ? `&s=${picked.join(",")}` : "";
  const href = (m: string, b?: string, keepS = true) => `/sales/log?month=${m}${b ? `&b=${b}` : ""}${keepS ? sq : ""}`;

  const monthRows = end < start ? [] : await every<LogRow>((a, z) => {
    let q = supabase.from("service_logs").select("id, log_no, service_date, branch_id, client_name, amount_paid_cents, state, session_no, created_at, merged_into, service_id, services(name)")
      .gte("service_date", start).lte("service_date", end).neq("state", "REJECTED");
    if (only) q = q.eq("branch_id", only.id);
    return q.order("service_date", { ascending: false }).order("created_at").order("id").range(a, z) as unknown as PromiseLike<{ data: LogRow[] | null }>;
  });
  // update-0125 (CHRIS Dec 9): sales tagged as backjobs get a marker (before update-0125 the read fails: none).
  const { data: bjData } = await supabase.from("backjob_cases").select("original_log_id, status").not("original_log_id", "is", null).limit(2000);
  const bjOpen = new Map<string, boolean>();
  for (const c of (bjData ?? []) as { original_log_id: string; status: string }[]) bjOpen.set(c.original_log_id, (bjOpen.get(c.original_log_id) ?? false) || !isClosed(c.status));
  // The service list comes from this month's entries (at the chosen branch), busiest first; picked ones always show.
  const opts = new Map<string, SvcOpt>();
  for (const r of monthRows) {
    if (!r.service_id) continue;
    const o = opts.get(r.service_id) ?? { id: r.service_id, name: r.services?.name ?? "Service", count: 0, approved: 0 };
    o.count += 1; if (r.state === "APPROVED") o.approved += Number(r.amount_paid_cents ?? 0);
    opts.set(r.service_id, o);
  }
  const missing = picked.filter((id) => !opts.has(id));
  if (missing.length) {
    const { data: svcs } = await supabase.from("services").select("id, name").in("id", missing);
    for (const v of (svcs ?? []) as { id: string; name: string }[]) opts.set(v.id, { id: v.id, name: v.name, count: 0, approved: 0 });
  }
  const options = [...opts.values()].sort((a, b) => b.approved - a.approved || b.count - a.count || a.name.localeCompare(b.name));
  const pickedSet = new Set(picked);
  const rows = picked.length ? monthRows.filter((r) => pickedSet.has(r.service_id ?? "")) : monthRows;
  const pickedNames = options.filter((o) => pickedSet.has(o.id)).map((o) => o.name);
  const days = groupByDay(rows);
  const name = new Map(clinics.map((b) => [b.id, b.name.replace(/ \(.*\)$/, "")]));
  const code = new Map(clinics.map((b) => [b.id, b.code]));
  const monthApproved = days.reduce((a, d) => a + d.approved, 0), monthWaiting = days.reduce((a, d) => a + d.waiting, 0);
  const monthCount = days.reduce((a, d) => a + d.entries.length, 0);
  const prevM = addMonths(`${ym}-01`, -1).slice(0, 7);

  return (
    <>
      <TopBar access={access} />
      <main className="sales-log">
        <h1>Sales log</h1>
        <p className="muted small">Every Service log entry behind <Link href="/sales/daily">Daily sales</Link>, grouped by date of service. Approved entries make the day&apos;s total; entries still waiting for sign-off are marked and not counted. Tap an entry to open it in the Service log, ready to fix.</p>
        <div className="sl-controls">
          <PeriodNav prev={href(prevM, sp.b)} next={ym < thisMonth ? href(addMonths(`${ym}-01`, 1).slice(0, 7), sp.b) : null} label={monthLabel(`${ym}-01`)}
            reset={ym !== thisMonth ? { href: href(thisMonth, sp.b), label: "This month" } : null} prevLabel="Previous month" nextLabel="Next month" />
          <Tabs label="Branch" tabs={[{ href: href(ym), label: "All branches", on: !only }, ...clinics.map((b) => ({ href: href(ym, b.code), label: b.name, on: only?.id === b.id }))]} />
          <ServiceFilter key={picked.join(",")} options={options} selected={picked} base={href(ym, sp.b, false)} />
        </div>
        {picked.length > 0 && (
          <p className="sl-svc-on small">Showing only <strong>{pickedNames.join(", ") || `${picked.length} services`}</strong> · <Link href={href(ym, sp.b, false)}>Show all services</Link></p>
        )}
        {end < start ? <p className="notice info">The Service log starts on Nov 25, 2026. Earlier months are in Daily sales only.</p> : (
          <>
            <p className="sl-month"><strong>{peso(monthApproved)}</strong> approved in {monthLabel(`${ym}-01`)}{only ? ` at ${name.get(only.id)}` : ""}{picked.length ? ` for ${picked.length === 1 ? pickedNames[0] ?? "1 service" : `${picked.length} services`}` : ""} · {monthCount.toLocaleString("en-US")} entries
              {monthWaiting > 0 && <span className="sl-wait"> · +{peso(monthWaiting)} waiting sign-off</span>}</p>
            {days.length === 0 ? <p className="muted">{picked.length ? "No entries for the picked services this month." : "No Service log entries this month yet."}</p> : days.map((d, i) => (
              <details key={d.date} className="card sl-day" open={i === 0}>
                <summary>
                  <span className="sl-date"><strong>{d.date === today ? `Today, ${dayLabel(d.date)}` : dayLabel(d.date)}</strong>
                    <span className="small muted">{d.entries.length} {d.entries.length === 1 ? "entry" : "entries"}</span></span>
                  {!only && <span className="sl-branches">{d.byBranch.map((b) => <span key={b.id} className="sl-bchip">{name.get(b.id) ?? "Other"} {peso(b.approved)}</span>)}</span>}
                  <span className="sl-total"><strong>{peso(d.approved)}</strong>{d.waiting > 0 && <span className="sl-wait small">+{peso(d.waiting)} waiting</span>}</span>
                  <span className="sl-chev" aria-hidden />
                </summary>
                <ul className="sl-list">
                  {d.entries.map((l) => (
                    <li key={l.id}>
                      <Link className={`sl-row${l.state === "APPROVED" ? "" : " waiting"}`} href={`/services?date=${l.service_date}&branch=${code.get(l.branch_id ?? "") ?? ""}&entry=${l.merged_into ?? l.id}&back=${encodeURIComponent(href(ym, sp.b))}#entry-${l.merged_into ?? l.id}`}>
                        <span className="sl-no small muted">{l.log_no ?? "–"}</span>
                        <span className="sl-client">{l.client_name || "Walk-in"}</span>
                        <span className="sl-svc small">{l.services?.name ?? "Service"}{(l.session_no ?? 1) > 1 ? ` · session ${l.session_no}` : ""}
                          {bjOpen.has(l.id) && <span className={`chg ${bjOpen.get(l.id) ? "down" : "neu"} sl-bj`}>Backjob{bjOpen.get(l.id) ? "" : " (closed)"}</span>}</span>
                        {!only && <span className="sl-br small muted">{name.get(l.branch_id ?? "") ?? ""}</span>}
                        <span className="sl-amt">{peso(Number(l.amount_paid_cents))}</span>
                        <span className={`sl-st small ${l.state === "APPROVED" ? "ok" : "wait"}`}>{l.state === "APPROVED" ? "Approved" : "Waiting"}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </>
        )}
      </main>
    </>
  );
}
