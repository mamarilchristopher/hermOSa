import Link from "next/link";
import { redirect } from "next/navigation";
import { can, requireAccess } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { manilaToday } from "@/lib/dates";
import { addDays } from "@/lib/insights";
import { adName } from "@/lib/promoRules";
import {
  TRACK_STEPS, casesByEmployee, caseStatus, clientKey, daysBetween, isClosed, numberVisits, rate, reasonText, sortCases, stepsReached, tally, topReason,
  type BackjobRow, type CaseEvent,
} from "@/lib/backjobs";
import { every } from "../../business/load";
import { Retag } from "./Retag";
import { CaseUpdate } from "./CaseUpdate";
import OpenOnHash from "@/components/OpenOnHash";

type Log = { id: string; service_date: string; client_name: string | null; service_id: string; performer_id: string; branch_id: string };
type Case = { id: string; client_name: string; branch_id: string | null; service_id: string | null; staff_id: string | null; status: string;
  resolution: string | null; refund_cents: number | null; opened_on: string; closed_on: string | null; original_log_id?: string | null;
  reason?: string | null; note?: string | null; source?: string | null; tagged_by?: string | null; tagged_at?: string | null };
type Tag = { service_log_id: string; staff_id: string | null; reason: string | null; original_log_id: string | null };
type Sale = { id: string; log_no: string | null; service_date: string; branch_id: string | null; merged_into: string | null };

const DAYS = 90;
const OPEN = "OPEN,ASKED_TO_VISIT,RETURNED,REFERRED_DOCTOR,IN_PROGRESS";
const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });
const shortTs = (ts: string) => new Date(ts).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" });
const pct = (x: number | null) => (x === null ? "–" : `${Math.round(x * 100)}%`);
const peso = (c: number) => `₱${(c / 100).toLocaleString("en-PH")}`;

/**
 * Backjob log (update-0088/0090, CHRIS Nov 27; update-0125, CHRIS Dec 9). Every employee has their own section with all
 * their backjob cases (empty when none). Each case shows what needs fixing, the handling stage tracker, and every time the
 * client came back (Visit 1, 2, 3 ...). Then totals per service and branch, and the backjob entries from the Service log.
 * Owners and the GM.
 */
export default async function Backjobs() {
  const { supabase, access, branches } = await requireAccess();
  if (!(can(access, ["OWNER"], null) || can(access, ["MANAGER"], null))) redirect("/me");
  preloadTopBar(access); // speed: the menu loads alongside this page's data
  const today = manilaToday();
  const from = addDays(today, -(DAYS - 1));

  const [bjs, paid, tagRes, { data: svcData }, { data: empData }, { data: ppl }] = await Promise.all([
    every<Log>((a, b) => supabase.from("service_logs").select("id, service_date, client_name, service_id, performer_id, branch_id")
      .eq("visit_kind", "BACKJOB").gte("service_date", from).lte("service_date", today).neq("state", "REJECTED").order("service_date", { ascending: false }).order("id").range(a, b)),
    every<{ performer_id: string }>((a, b) => supabase.from("service_logs").select("performer_id")
      .eq("visit_kind", "PAID").gte("service_date", from).lte("service_date", today).neq("state", "REJECTED").order("id").range(a, b)),
    supabase.from("backjob_tags").select("service_log_id, staff_id, reason, original_log_id"),
    supabase.from("services").select("id, name"),
    supabase.from("employees").select("id, full_name, active, position, branch_id").order("full_name"),
    supabase.rpc("chat_people"),
  ]);
  // Cases: open ones whatever their age, the rest opened or closed in the same 90 days. update-0125 adds the tag columns.
  const caseOr = `status.in.(${OPEN}),closed_on.gte.${from},opened_on.gte.${from}`;
  let caseRes = await supabase.from("backjob_cases").select("id, client_name, branch_id, service_id, staff_id, status, resolution, refund_cents, opened_on, closed_on, original_log_id, reason, note, source, tagged_by, tagged_at")
    .or(caseOr).order("opened_on", { ascending: false }).limit(500);
  const stagesMissing = !!caseRes.error;
  if (caseRes.error) caseRes = await supabase.from("backjob_cases").select("id, client_name, branch_id, service_id, staff_id, status, resolution, refund_cents, opened_on, closed_on, original_log_id")
    .or(caseOr.replace(`,opened_on.gte.${from}`, "")).order("opened_on", { ascending: false }).limit(500) as typeof caseRes;
  const casesMissing = !!caseRes.error;
  const cases = sortCases((caseRes.data ?? []) as Case[]);
  const caseIds = cases.map((c) => c.id);
  const [{ data: evData }, { data: caseTags }] = await Promise.all([
    !stagesMissing && caseIds.length ? supabase.from("backjob_case_events").select("id, case_id, kind, stage, note, refund_cents, visit_date, service_log_id, created_by, created_at").in("case_id", caseIds).order("created_at") : Promise.resolve({ data: [] }),
    !casesMissing && caseIds.length ? supabase.from("backjob_tags").select("service_log_id, case_id").in("case_id", caseIds) : Promise.resolve({ data: [] }),
  ]);
  const events = (evData ?? []) as CaseEvent[];
  const eventsOf = new Map<string, CaseEvent[]>();
  for (const e of events) eventsOf.set(e.case_id, [...(eventsOf.get(e.case_id) ?? []), e]);
  // Before update-0125 there is no visit history: each case's backjob entries are its visits.
  const tagCount = new Map<string, number>();
  for (const t of (caseTags ?? []) as { case_id: string }[]) tagCount.set(t.case_id, (tagCount.get(t.case_id) ?? 0) + 1);
  const caseOfLog = new Map(((caseTags ?? []) as { service_log_id: string; case_id: string }[]).map((t) => [t.service_log_id, t.case_id]));
  // The first treatment's sale and each return visit's Service log entry, for their SL numbers and links.
  const saleIds = [...new Set([...cases.map((c) => c.original_log_id), ...events.map((e) => e.service_log_id)].filter(Boolean) as string[])];
  const { data: saleData } = saleIds.length ? await supabase.from("service_logs").select("id, log_no, service_date, branch_id, merged_into").in("id", saleIds) : { data: [] };
  const sales = new Map(((saleData ?? []) as Sale[]).map((s) => [s.id, s]));

  const tagsMissing = !!tagRes.error;
  const tags = new Map(((tagRes.data ?? []) as Tag[]).map((t) => [t.service_log_id, t]));
  const svc = Object.fromEntries(((svcData ?? []) as { id: string; name: string }[]).map((s) => [s.id, adName(s.name)]));
  const emps = (empData ?? []) as { id: string; full_name: string; active: boolean; position: string | null; branch_id: string | null }[];
  const ename = Object.fromEntries(emps.map((e) => [e.id, e.full_name]));
  const clinics = new Set(branches.filter((b) => b.kind === "CLINIC").map((b) => b.id));
  const hasCase = new Set(cases.map((c) => c.staff_id).filter(Boolean) as string[]);
  const people = emps.filter((e) => (e.active && !/general\s*manager|\bcsr\b/i.test(e.position ?? "") && (!e.branch_id || clinics.has(e.branch_id))) || hasCase.has(e.id))
    .map((e) => ({ id: e.id, name: e.full_name }));
  const userName = new Map<string, string>([...((Array.isArray(ppl) ? ppl : []) as { id: string; name: string }[]).map((x) => [x.id, x.name] as [string, string]), [access.user_id, access.display_name]]);
  const bName = Object.fromEntries(branches.map((b) => [b.id, b.name.replace(/ \(.*\)$/, "")]));
  const bCode = Object.fromEntries(branches.map((b) => [b.id, b.code]));
  const saleHref = (s: Sale) => `/services?date=${s.service_date}&branch=${bCode[s.branch_id ?? ""] ?? "ALL"}&entry=${s.merged_into ?? s.id}#entry-${s.merged_into ?? s.id}`;

  // Totals: one case = one client issue with one treatment (several return visits still count once).
  const recent = cases.filter((c) => c.opened_on >= from);
  const openCases = cases.filter((c) => !isClosed(c.status));
  const visitsOf = (c: Case) => (stagesMissing ? tagCount.get(c.id) ?? 0 : numberVisits(eventsOf.get(c.id) ?? []).length);
  const returnVisits = stagesMissing ? bjs.length : events.filter((e) => e.kind === "RETURN" && (e.visit_date ?? "") >= from).length;
  const asRows = (list: Case[]): BackjobRow[] => list.map((c) => ({ id: c.id, date: c.opened_on, client: c.client_name, serviceId: c.service_id ?? "", staffId: c.staff_id, reason: c.reason ?? null }));
  const overall = tally(asRows(recent), () => "all")[0];
  const byService = tally(asRows(recent), (r) => r.serviceId || null);
  const branchOf = new Map(recent.map((c) => [c.id, c.branch_id]));
  const byBranch = tally(asRows(recent), (r) => branchOf.get(r.id) ?? null);
  const byClient = tally(asRows(cases), (r) => clientKey(r.client) || null).filter((t) => t.count >= 2);
  const clientName = new Map(cases.map((c) => [clientKey(c.client_name), c.client_name]));
  const treatments = new Map<string, number>();
  for (const p of paid) treatments.set(p.performer_id, (treatments.get(p.performer_id) ?? 0) + 1);
  const allRate = rate(recent.length, paid.length);
  const staffRows = casesByEmployee(people, cases);
  const noStaff = cases.filter((c) => !c.staff_id);
  const refunded = cases.reduce((n, c) => n + ((c.status === "REFUND_QUITCLAIM" || c.status === "REFUNDED") && c.closed_on && c.closed_on >= from ? c.refund_cents ?? 0 : 0), 0);

  // The Service log's backjob entries (last 90 days), with who did the first treatment, for the "Change" fix.
  const rows: (BackjobRow & { log: Log })[] = bjs.map((l) => {
    const t = tags.get(l.id);
    return { id: l.id, date: l.service_date, client: (l.client_name ?? "").trim(), serviceId: l.service_id, staffId: t?.staff_id ?? (tagsMissing ? l.performer_id : null), reason: t?.reason ?? null, log: l };
  });
  const caseById = new Map(cases.map((c) => [c.id, c]));

  const caseCard = (c: Case) => {
    const st = caseStatus(c.status);
    const ev = eventsOf.get(c.id) ?? [];
    const visits = numberVisits(ev);
    const reached = stepsReached(c.status, ev);
    const waited = daysBetween(c.opened_on, c.closed_on ?? today);
    const sale = c.original_log_id ? sales.get(c.original_log_id) : undefined;
    const n = visitsOf(c);
    const history = ev.filter((e) => e.kind !== "RETURN").slice().reverse();
    return (
      <div key={c.id} id={`case-${c.id}`} className={`bj-case${st.closed ? " closed" : ""}`}>
        <div className="bj-case-top">
          <b className="bj-case-client">{c.client_name}</b>
          <span className={`chg ${st.tone}`}>{st.label}</span>
        </div>
        <div className="small">{(c.service_id && svc[c.service_id]) || "Service"}{c.branch_id && bName[c.branch_id] ? ` · ${bName[c.branch_id]}` : ""}
          {" · "}First treatment {sale ? <Link href={saleHref(sale)}>{short(sale.service_date)}{sale.log_no ? ` (${sale.log_no})` : ""}</Link> : <span className="muted">not found</span>}</div>
        {(c.reason || c.note) && <div className="bj-case-why small"><b>{c.reason ? reasonText(c.reason) : "Reason"}</b>{c.note ? `: ${c.note}` : ""}</div>}
        <div className="small muted">
          {c.source === "SALE" ? `Tagged by ${userName.get(c.tagged_by ?? "") ?? "management"}${c.tagged_at ? ` · ${shortTs(c.tagged_at)}` : ""}` : `Opened by a backjob entry · ${short(c.opened_on)}`}
          {st.closed ? ` · closed ${c.closed_on ? short(c.closed_on) : ""} after ${waited} day${waited === 1 ? "" : "s"}` : ` · open ${waited} day${waited === 1 ? "" : "s"}`}
        </div>
        {!stagesMissing && (
          <ol className="bj-track" aria-label="Handling stage">
            {TRACK_STEPS.map((s, i) => (
              <li key={s} className={`${reached.has(i) ? "done" : ""}${st.step === i ? " now" : ""}`}>
                <i aria-hidden /><span>{i === 4 && st.closed ? st.label : s}</span>
              </li>
            ))}
          </ol>
        )}
        <div className="bj-visits">
          <div className="small"><b>{n === 0 ? "Not back yet" : `Returned ${n}×`}</b></div>
          {visits.length > 0 && (
            <ol className="bj-visit-list">
              {visits.map((v) => {
                const s = v.service_log_id ? sales.get(v.service_log_id) : undefined;
                return (
                  <li key={v.id}>
                    <span className="bj-visit-n">Visit {v.n}</span>
                    <span className="small">{v.visit_date ? short(v.visit_date) : ""}
                      {s ? <> · <Link href={saleHref(s)}>{s.log_no ?? "Backjob entry"}</Link></> : null}
                      {v.note ? <span className="muted"> · {v.note}</span> : null}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
        {(c.status === "REFUND_QUITCLAIM" || c.status === "REFUNDED") && c.refund_cents ? <div className="small"><b>Refund: {peso(c.refund_cents)}</b></div> : null}
        {c.resolution && <div className="bj-case-note small">{c.resolution}</div>}
        {history.length > 0 && (
          <details className="bj-history small">
            <summary>History ({history.length})</summary>
            <ul>
              {history.map((e) => (
                <li key={e.id}><span className="muted">{shortTs(e.created_at)}</span> {e.kind === "TAGGED" ? `Tagged as a backjob: ${reasonText(e.stage)}` : caseStatus(e.stage).label}
                  {e.refund_cents ? ` (${peso(e.refund_cents)})` : ""}{e.note ? ` · ${e.note}` : ""}
                  <span className="muted"> · {userName.get(e.created_by ?? "") ?? "management"}</span></li>
              ))}
            </ul>
          </details>
        )}
        {!casesMissing && <CaseUpdate id={c.id} status={c.status} refund={c.refund_cents} today={today} removable={!stagesMissing && c.source === "SALE" && n === 0} />}
      </div>
    );
  };

  return (
    <>
      <TopBar access={access} />
      <main className="backjobs">
        <div className="biz-head"><h1>Backjob log</h1><span className="muted">Last {DAYS} days · all branches · open cases of any age</span></div>
        {tagsMissing && <div className="notice warn">Linking each backjob to the first treatment and its staff starts once the owner runs database update-0088.</div>}
        {stagesMissing && !casesMissing && <div className="notice warn">Tagging a sale as a backjob, the stage tracker and numbered return visits start once the owner runs database update-0125.</div>}
        <p className="small muted bj-how">To tag a backjob, open the client&apos;s sale in the Service log and tap <b>Tag as backjob</b>. The staff who did it (Done by) is notified. Backjobs don&apos;t change commission.</p>

        <div className="biz-kpis">
          <div className="card biz-kpi"><div className="label">Backjob cases</div><div className="value">{casesMissing ? rows.length : recent.length}</div><div className="sub muted">{openCases.length} open now</div></div>
          <div className="card biz-kpi"><div className="label">Backjob rate</div><div className="value">{pct(allRate)}</div><div className="sub muted">of {paid.length} paid treatments</div></div>
          <div className="card biz-kpi"><div className="label">Return visits</div><div className="value">{returnVisits}</div><div className="sub muted">clients who came back for a fix</div></div>
          <div className="card biz-kpi"><div className="label">Top reason</div><div className="value bj-reason-val">{overall ? topReason(overall) || "Not given" : "–"}</div></div>
        </div>

        {casesMissing ? (
          <div className="notice warn">Cases per client start once the owner runs database update-0090.</div>
        ) : (
          <section className="bj-staff">
            <h2>By employee <small>who did the first treatment (Lead or Solo)</small></h2>
            {noStaff.length > 0 && (
              <details className="card bj-emp" open>
                <summary><span className="bj-emp-name">Staff not found</span><span className="chg down">{noStaff.length}</span>
                  <span className="small muted bj-emp-sub">Set who did the first treatment with Change under Backjob entries below.</span></summary>
                <div className="bj-cases">{noStaff.map(caseCard)}</div>
              </details>
            )}
            {staffRows.map((p) => {
              const r = rate(recent.filter((c) => c.staff_id === p.id).length, treatments.get(p.id) ?? 0);
              const visits = p.cases.reduce((n, c) => n + visitsOf(c), 0);
              return (
                <details key={p.id} className={`card bj-emp${p.cases.length ? "" : " empty"}`} open={p.open > 0}>
                  <summary>
                    <span className="bj-emp-name"><Link href={`/people/${p.id}`}>{p.name}</Link></span>
                    {p.cases.length > 0 ? <>
                      {p.open > 0 && <span className="chg down">{p.open} open</span>}
                      <span className="chg neu">{p.cases.length} case{p.cases.length === 1 ? "" : "s"}</span>
                      <span className="small muted bj-emp-sub">{visits > 0 ? `client came back ${visits}× · ` : ""}rate {pct(r)}</span>
                    </> : <span className="small muted bj-emp-sub">No backjobs</span>}
                  </summary>
                  {p.cases.length > 0 ? <div className="bj-cases">{p.cases.map(caseCard)}</div> : <div className="bj-empty" aria-hidden />}
                </details>
              );
            })}
            <p className="small muted">Rate = backjob cases opened in the last {DAYS} days ÷ paid treatments they did (shown from 5 treatments). Refunds closed in the last {DAYS} days: {peso(refunded)}.</p>
          </section>
        )}

        <div className="biz-row">
          <div className="card">
            <h2>By service</h2>
            {byService.length === 0 && <p className="small muted">No backjob cases in the last {DAYS} days.</p>}
            <ul className="bj-list">
              {byService.slice(0, 10).map((t) => (
                <li key={t.key}><b>{svc[t.key] ?? "Service"}</b><span className="chg neu">{t.count}</span><span className="small muted">{topReason(t) || "Reason not given"}</span></li>
              ))}
            </ul>
          </div>
          <div className="card">
            <h2>By branch</h2>
            {byBranch.length === 0 && <p className="small muted">No backjob cases in the last {DAYS} days.</p>}
            <ul className="bj-list">
              {byBranch.map((t) => (
                <li key={t.key}><b>{bName[t.key] ?? "Branch"}</b><span className="chg neu">{t.count}</span><span className="small muted">{topReason(t) || "Reason not given"}</span></li>
              ))}
            </ul>
          </div>
        </div>

        <div className="biz-row">
          <div className="card">
            <h2>Why <small>what needed fixing</small></h2>
            <ul className="bj-list">
              {overall && Object.entries(overall.reasons).sort((a, b) => b[1] - a[1]).map(([k, n]) => (
                <li key={k}><b>{k === "NONE" ? "Not given" : reasonText(k)}</b><span className="chg neu">{n}</span></li>
              ))}
            </ul>
          </div>
          <div className="card">
            <h2>Clients with repeat issues <small>2+ cases</small></h2>
            {byClient.length === 0 && <p className="small muted">No client has more than one case.</p>}
            <ul className="bj-list">
              {byClient.slice(0, 12).map((t) => (
                <li key={t.key}><b>{clientName.get(t.key)}</b><span className="chg down">{t.count}×</span><span className="small muted">{topReason(t) || "Reason not given"} · last {short(t.last)}</span></li>
              ))}
            </ul>
          </div>
        </div>

        <div className="card">
          <h2>Backjob entries <small>from the Service log</small></h2>
          {rows.length === 0 && <p className="small muted">None in the last {DAYS} days.</p>}
          <div className="bj-recent">
            {rows.slice(0, 60).map((r) => {
              const c = caseById.get(caseOfLog.get(r.id) ?? "");
              return (
                <div key={r.id} className="bj-row">
                  <span className="bj-date">{short(r.date)}</span>
                  <span className="bj-main"><b>{r.client || "Client"}</b> · {svc[r.serviceId] ?? "Service"}<span className="small muted"> · {bName[r.log.branch_id] ?? ""}</span></span>
                  <span className="bj-who small">First treatment: <b>{r.staffId ? ename[r.staffId] ?? "Staff" : "not found"}</b> · {reasonText(r.reason)}
                    {c ? <> · <a href={`#case-${c.id}`} className={`chg ${caseStatus(c.status).tone}`}>{caseStatus(c.status).label}</a></> : null}</span>
                  {!tagsMissing && <Retag log={r.id} staff={r.staffId} reason={r.reason} people={people} />}
                </div>
              );
            })}
          </div>
        </div>
        <OpenOnHash />
      </main>
    </>
  );
}
