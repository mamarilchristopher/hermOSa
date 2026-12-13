import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess, branchesFor, can } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { centsToPhp } from "@/lib/csv";
import { manilaToday } from "@/lib/dates";
import { addMonths, monthEnd, monthLabel } from "@/lib/insights";
import { CommissionLines, type Line } from "../CommissionLines";
import { EmployeeForm } from "../EmployeeForm";
import { StartDateForm } from "../StartDateForm";
import { NicknameForm } from "../NicknameForm";
import { Reveal } from "@/components/Reveal";
import { DetailsView } from "@/components/DetailsView";
import type { Details } from "@/lib/employeeDetails";
import { Uid } from "@/components/Uid";
import { LiveRefresh } from "@/app/business/expenses/all/Live";
import { CaItem } from "@/app/cash-advance/CaItem";
import { CA_COLS, caBalance, shapeCa, type CaPayment, type CaSkip } from "@/lib/cashAdvance";
import { peso } from "@/lib/payroll";


export default async function Employee({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ month?: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { supabase, access, branches } = await requireAccess();
  preloadTopBar(access); // speed: the menu loads alongside this page's data
  const { data: e } = await supabase.from("employees").select("*").eq("id", id).maybeSingle();
  if (!e) notFound();
  const sp = await searchParams;
  const thisMonth = manilaToday().slice(0, 7);
  const ym = /^\d{4}-\d{2}$/.test(sp.month ?? "") && sp.month! <= thisMonth ? sp.month! : thisMonth;
  const start = `${ym}-01`, end = monthEnd(start);
  const { data } = await supabase.from("commission_lines")
    .select("id, role, amount_cents, service_logs!inner(id, service_date, state, photos_due, amount_paid_cents, branch_id, services(name))")
    .eq("employee_id", id).gte("service_logs.service_date", start).lte("service_logs.service_date", end);
  const lines = ((data ?? []) as unknown as Line[]).sort((a, b) => a.service_logs.service_date.localeCompare(b.service_logs.service_date));
  const approved = lines.filter((l) => l.service_logs.state === "APPROVED" && !l.service_logs.photos_due).reduce((s, l) => s + Number(l.amount_cents), 0);
  const pending = lines.filter((l) => l.service_logs.state === "PENDING" && !l.service_logs.photos_due).reduce((s, l) => s + Number(l.amount_cents), 0);
  const byRole = (r: string) => lines.filter((l) => l.role === r && l.service_logs.state === "APPROVED" && !l.service_logs.photos_due).reduce((s, l) => s + Number(l.amount_cents), 0);
  const branchName = Object.fromEntries(branches.map((b) => [b.id, b.name]));
  const canEdit = can(access, ["OWNER", "HR", "MANAGER"], e.branch_id);
  const isOwner = can(access, ["OWNER"], null);
  // Owners and the General Manager (company-wide manager) may override the start date.
  const ownerLevel = isOwner || access.grants.some((g) => g.role === "MANAGER" && !g.branch_id);
  const { data: users } = isOwner ? await supabase.from("app_users").select("id, display_name").eq("active", true).order("display_name") : { data: null };
  const isMe = e.app_user_id === access.user_id;
  // Approved personal details (IDs, bank): owners only. RLS enforces the same.
  const { data: det } = isOwner ? await supabase.from("employee_details").select("data, approved_at").eq("employee_id", e.id).maybeSingle() : { data: null };
  // Commission is confidential: only the person and management may open this page.
  if (!isMe && !can(access, ["OWNER", "FINANCE", "HR", "AUDITOR", "MANAGER"], e.branch_id)) notFound();
  const prev = addMonths(start, -1).slice(0, 7), next = addMonths(start, 1).slice(0, 7);
  // v1.21.0 (update-0136): their cash advances, live. RLS shows them to the person, the owners and the GM only.
  const [{ data: caData }, { data: caSkips }, { data: sss }] = await Promise.all([
    supabase.from("cash_advances").select(CA_COLS).eq("employee_id", id).order("requested_at", { ascending: false }),
    supabase.from("cash_advance_skips").select("id, employee_id, period_start, state, reason, decision_note, requested_at").eq("employee_id", id),
    supabase.from("sss_loans").select("id").eq("employee_id", id).eq("active", true),
  ]);
  const cas = (caData ?? []).map((r) => shapeCa(r as Record<string, unknown>));
  const { data: caPayData } = cas.length
    ? await supabase.from("cash_advance_payments").select("id, cash_advance_id, kind, amount_cents, paid_on, payslip_id, note").in("cash_advance_id", cas.map((c) => c.id)).order("paid_on")
    : { data: [] };
  const caPays = ((caPayData ?? []) as CaPayment[]).map((p) => ({ ...p, amount_cents: Number(p.amount_cents) }));
  const caOwed = cas.filter((c) => ["GIVEN", "DISPUTED", "ACTIVE"].includes(c.state)).reduce((t, c) => t + caBalance(c, caPays), 0);
  const asOf = new Date().toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

  return (
    <>
      <TopBar access={access} />
      <main>
        {!isMe && <nav className="crumbs"><Link className="back" href="/people">← Employees</Link></nav>}
        <h1>{isMe ? "My commissions" : e.full_name} <Uid v={e.uid} /></h1>
        <p className="muted small">{e.position ?? "Staff"} · {branchName[e.branch_id]} · {e.commission_eligible ? "commission-based" : "not commission-based"}{e.hire_date && ` · started ${new Date(`${e.hire_date}T00:00:00+08:00`).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" })}`}{!e.active && " · inactive"}</p>

        <div className="periods card">
          <div className="segmented">
            <Link href={`/people/${id}?month=${prev}`}>← {monthLabel(prev)}</Link>
            <Link href={`/people/${id}?month=${ym}`} className="on">{monthLabel(ym)}</Link>
            {ym < thisMonth && <Link href={`/people/${id}?month=${next}`}>{monthLabel(next)} →</Link>}
          </div>
        </div>

        <div className="grid">
          {isMe ? (
            <>
              <div className="card stat hero"><Reveal label={`Approved commission, ${monthLabel(ym)}`} note="This is what goes to payroll">{centsToPhp(approved)}</Reveal></div>
              <div className="card stat"><Reveal label="Waiting sign-off" note="Counts once a manager approves">{centsToPhp(pending)}</Reveal></div>
            </>
          ) : (
            <>
              <div className="card stat hero"><div className="label">Approved commission, {monthLabel(ym)}</div><div className="value">{centsToPhp(approved)}</div><div className="note">This is what goes to payroll</div></div>
              <div className="card stat"><div className="label">Waiting sign-off</div><div className="value">{centsToPhp(pending)}</div><div className="note">Counts once a manager approves</div></div>
            </>
          )}
          <div className="card stat"><div className="label">By type (approved)</div>
            <dl className="kv" style={{ borderTop: 0, paddingTop: 0, marginTop: 6 }}>
              <dt>Lead</dt><dd>{centsToPhp(byRole("LEAD"))}</dd>
              <dt>Assist</dt><dd>{centsToPhp(byRole("ASSIST"))}</dd>
              <dt>Solo</dt><dd>{centsToPhp(byRole("SOLO"))}</dd>
            </dl>
          </div>
        </div>

        <h2>Commission lines</h2>
        <CommissionLines lines={lines} branchName={branchName} empty={`No commission in ${monthLabel(ym)}.`} />

        {(cas.length > 0 || (sss ?? []).length > 0) && (
          <div className="card">
            <h2>Cash advances</h2>
            <LiveRefresh asOf={asOf} />
            <p className="small" style={{ marginTop: 0 }}>Still owes <strong>{peso(caOwed)}</strong> · <Link href="/cash-advance">Open Cash advance ›</Link></p>
            {(sss ?? []).length > 0 && <p className="small muted">SSS loan: not deducted yet, waiting for Accounting to confirm the amount.</p>}
            {cas.map((c) => <CaItem key={c.id} c={c} pays={caPays} today={manilaToday()} own={isMe} skips={(caSkips ?? []) as CaSkip[]} />)}
          </div>
        )}

        {isOwner && (
          <details className="card">
            <summary><strong>Personal, government and payroll details</strong> <span className="small muted">
              {det ? `approved ${String(det.approved_at).slice(0, 10)} · owners only` : "not sent or not approved yet"}</span></summary>
            {det ? <DetailsView data={det.data as Details} /> : <p className="small muted">They fill these in from their Home page. Review them under Staff details.</p>}
          </details>
        )}
        {canEdit && (
          <div className="card">
            <h2>Nickname</h2>
            <NicknameForm id={e.id} nickname={(e as { nickname?: string | null }).nickname ?? null} />
          </div>
        )}
        {ownerLevel && (
          <div className="card">
            <h2>Start date</h2>
            <StartDateForm id={e.id} date={e.hire_date} />
          </div>
        )}
        {canEdit && !isMe && (
          <div className="card">
            <h2>Edit details</h2>
            <EmployeeForm branches={branchesFor(access, branches, ["OWNER", "HR", "MANAGER"]).map((b) => ({ id: b.id, name: b.name }))}
              logins={users ? users.map((u) => ({ id: u.id, name: u.display_name })) : null} employee={e} />
          </div>
        )}
      </main>
    </>
  );
}
