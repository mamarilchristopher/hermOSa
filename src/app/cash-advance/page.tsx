import Link from "next/link";
import { AddPanel, Stat, Stats } from "@/components/Controls";
import { can, requireAccess } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { Uid } from "@/components/Uid";
import { HelpLine } from "@/components/HelpLine";
import { LiveRefresh } from "@/app/business/expenses/all/Live";
import { longDate, manilaToday, peso } from "@/lib/payroll";
import {
  CA_COLS, DEDUCT_ON_SHORT, STATE_TEXT, caBalance, cutoffStart, nextCutoff, nextDeduction, paydayIso, payslipName, shapeCa,
  type CaPayment, type CaSkip,
} from "@/lib/cashAdvance";
import { CaItem } from "./CaItem";
import { AddForm, ConfirmForm, DecideForm, DecideSkipForm, GiveForm, ManageTools, RequestForm, SkipRequestForm, SmallButton, SssForm } from "./Forms";

type Emp = { id: string; uid: string | null; full_name: string; app_user_id: string | null; active: boolean };
type Loan = { id: string; employee_id: string; amount_cents: number | null; schedule: "FIRST" | "SECOND" | "BOTH"; note: string | null };

/** Cash advance (v1.21.0, update-0136, CHRIS Dec 13 2026): ask, approve, hand over, confirm, pay back on payslips. */
export default async function CashAdvancePage() {
  const { supabase, access } = await requireAccess();
  preloadTopBar(access); // speed: the menu loads alongside this page's data
  const mgmt = can(access, ["OWNER"], null) || can(access, ["MANAGER"], null);
  const today = manilaToday();
  const asOf = new Date().toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const [{ data: me }, ca, { data: payData }, { data: skipData }, { data: emps }, { data: rates }, { data: finals }, { data: loanData }] = await Promise.all([
    supabase.from("employees").select("id").eq("app_user_id", access.user_id).eq("active", true).order("created_at").limit(1).maybeSingle(),
    supabase.from("cash_advances").select(CA_COLS).order("requested_at", { ascending: false }).limit(500),
    supabase.from("cash_advance_payments").select("id, cash_advance_id, kind, amount_cents, paid_on, payslip_id, note").order("paid_on").limit(3000),
    supabase.from("cash_advance_skips").select("id, employee_id, period_start, state, reason, decision_note, requested_at").order("period_start", { ascending: false }).limit(300),
    supabase.from("employees").select("id, uid, full_name, app_user_id, active").order("full_name"),
    supabase.from("pay_settings").select("employee_id, basis, rate_cents"),
    supabase.from("payroll_runs").select("period_start").eq("state", "FINAL"),
    mgmt ? supabase.from("sss_loans").select("id, employee_id, amount_cents, schedule, note").eq("active", true) : Promise.resolve({ data: [] }),
  ]);
  if (ca.error) {
    return (<><TopBar access={access} /><main><h1>Cash advance</h1>
      <div className="notice info">{ca.error.code === "42P01" ? "The owner needs to run update-0136 in Supabase first." : "Could not load. Try again."}</div></main></>);
  }
  const all = (ca.data ?? []).map((r) => shapeCa(r as Record<string, unknown>));
  const pays = ((payData ?? []) as CaPayment[]).map((p) => ({ ...p, amount_cents: Number(p.amount_cents) }));
  const skips = (skipData ?? []) as CaSkip[];
  const who = new Map(((emps ?? []) as Emp[]).map((e) => [e.id, e]));
  const limitOf = new Map(((rates ?? []) as { employee_id: string; basis: string; rate_cents: number }[])
    .map((r) => [r.employee_id, r.basis === "MONTHLY" ? Number(r.rate_cents) : Number(r.rate_cents) * 26]));
  const finalSet = new Set(((finals ?? []) as { period_start: string }[]).map((r) => r.period_start));
  const owedBy = (emp: string) => all.filter((c) => c.employee_id === emp && ["GIVEN", "DISPUTED", "ACTIVE"].includes(c.state)).reduce((t, c) => t + caBalance(c, pays), 0);
  const name = (emp: string) => who.get(emp)?.full_name ?? "Staff";

  // Payslips that can still change: this cutoff and the next few.
  const now = cutoffStart(today);
  const upcoming: string[] = [];
  for (let p = now; upcoming.length < 4; p = nextCutoff(p)) if (!finalSet.has(p)) upcoming.push(p);
  const opt = (p: string) => ({ value: p, label: `${payslipName(p)} (paid ${longDate(paydayIso(p))})` });

  const mine = me ? all.filter((c) => c.employee_id === me.id) : [];
  const myOwed = me ? owedBy(me.id) : 0;
  const myActive = mine.filter((c) => c.state === "ACTIVE" && caBalance(c, pays) > 0);
  const myNext = myActive.map((c) => nextDeduction(c, today)).sort()[0];
  const mySkips = me ? skips.filter((s) => s.employee_id === me.id && s.period_start >= now) : [];
  const skipPeriods = [now, nextCutoff(now)].filter((p) => !finalSet.has(p) && !mySkips.some((s) => s.period_start === p && (s.state === "PENDING" || s.state === "APPROVED")));

  const others = mgmt ? all : [];
  const pending = others.filter((c) => c.state === "PENDING");
  const toGive = others.filter((c) => c.state === "APPROVED" || c.state === "DISPUTED");
  const toConfirm = others.filter((c) => c.state === "GIVEN");
  const active = others.filter((c) => c.state === "ACTIVE");
  const closed = others.filter((c) => ["PAID", "DECLINED", "CANCELLED"].includes(c.state)).slice(0, 40);
  const skipWaiting = mgmt ? skips.filter((s) => s.state === "PENDING") : [];
  const loans = ((loanData ?? []) as Loan[]).map((l) => ({ ...l, amount_cents: l.amount_cents == null ? null : Number(l.amount_cents) }));
  const staffList = ((emps ?? []) as Emp[]).filter((e) => e.active && e.id !== me?.id)
    .map((e) => ({ id: e.id, name: e.full_name, limit: limitOf.get(e.id) ?? null, owed: owedBy(e.id) }));
  const totalOut = active.reduce((t, c) => t + caBalance(c, pays), 0) + toConfirm.reduce((t, c) => t + caBalance(c, pays), 0);

  const mineBlock = me && (
          <>
            {mgmt && <h2 style={{ marginTop: 28 }}>Mine</h2>}
            {mine.filter((c) => c.state === "GIVEN").map((c) => (
              <div key={c.id} className="card ca-confirm">
                <h2>Confirm your cash advance</h2>
                <p style={{ margin: "0 0 8px" }}>Management recorded <strong>{peso(c.given_cents)}</strong> {c.given_method === "TRANSFER" ? "transferred to you" : "handed to you in cash"} on {longDate(c.given_on)}.
                  {c.given_note && <span className="muted"> ({c.given_note})</span>} Is that the amount you received?</p>
                <ConfirmForm id={c.id} amount={c.given_cents ?? 0} />
              </div>
            ))}
            {(mine.length > 0 || myOwed > 0) && (
              <Stats>
                <Stat hero label="You still owe" value={peso(myOwed)} note={myActive.length ? `${myActive.length} cash advance${myActive.length > 1 ? "s" : ""} paying back` : "Nothing being paid back"} />
                <Stat label="Next deduction" value={myNext ? longDate(paydayIso(myNext)) : "—"}
                  note={myNext ? `${peso(myActive.filter((c) => nextDeduction(c, today) === myNext).reduce((t, c) => t + Math.min(c.per_cutoff_cents, caBalance(c, pays)), 0))} on that payslip${mySkips.some((s) => s.period_start === myNext && s.state === "APPROVED") ? " (skipped)" : ""}` : undefined} />
              </Stats>
            )}

            <AddPanel title="Ask for a cash advance" hint="Usual most: 1 month of basic pay" open={!mgmt && mine.length === 0}>
              <RequestForm limit={limitOf.get(me.id) ?? null} owed={myOwed} />
            </AddPanel>

            {myActive.length > 0 && skipPeriods.length > 0 && (
              <AddPanel title="Skip a deduction" hint="This payslip or the next">
                <SkipRequestForm periods={skipPeriods.map(opt)} />
              </AddPanel>
            )}
            {mySkips.length > 0 && (
              <div className="card">
                <h2>Skip requests</h2>
                <ul className="plain-list">
                  {mySkips.map((s) => (
                    <li key={s.id}>
                      <span>{payslipName(s.period_start)}{s.reason && <span className="small muted"> · {s.reason}</span>}{s.decision_note && <span className="small muted"> · {s.decision_note}</span>}</span>
                      <span>{s.state === "PENDING" && <SmallButton action="cancel" id={s.id} label="Withdraw" />}{" "}
                        <span className={`pill ${s.state === "APPROVED" ? "PUBLISHED" : s.state === "PENDING" ? "STAGED" : "REVERSED"}`}>{s.state === "APPROVED" ? "Skipped" : s.state === "PENDING" ? "Waiting" : s.state === "DECLINED" ? "Not approved" : "Withdrawn"}</span></span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {mine.length > 0 && (
              <div className="card">
                <h2>My cash advances</h2>
                {mine.map((c) => <CaItem key={c.id} c={c} pays={pays} today={today} own />)}
              </div>
            )}
          </>
        );

  return (
    <>
      <TopBar access={access} />
      <main>
        <h1>Cash advance</h1>
        <HelpLine more={<>Ask here for a cash advance. The usual most is 1 month of basic pay; more can be approved by management. Once it is approved,
          management records the money handed to you and you confirm the amount. It is then paid back on your payslips (the 15th, the end of the month, or both),
          a set amount each time, until the balance is zero. You can ask to skip one payslip; the balance stays.</>}>
          Ask, track and pay back cash advances.</HelpLine>
        <LiveRefresh asOf={asOf} />

        {/* ---------- Management ---------- */}
        {mgmt && (
          <>
            <h2>Everyone</h2>
            <Stats>
              <Stat hero label="Owed to the clinic" value={peso(totalOut)} note={`${active.length} paying back`} />
              <Stat label="To approve" value={String(pending.length + skipWaiting.length)} tone={pending.length + skipWaiting.length ? "warn" : undefined} note="Cash advances and skips" />
              <Stat label="To hand over" value={String(toGive.length)} tone={toGive.length ? "warn" : undefined} note={`${toConfirm.length} waiting for staff to confirm`} />
            </Stats>

            <div className="card">
              <h2>Waiting for you ({pending.length + skipWaiting.length})</h2>
              {pending.length + skipWaiting.length === 0 && <p className="muted small" style={{ margin: 0 }}>Nothing to approve.</p>}
              {pending.map((c) => {
                const lim = c.limit_cents, over = lim == null || c.requested_cents + c.owed_cents > lim;
                return (
                  <div key={c.id} className="leave-review">
                    <p style={{ margin: "0 0 4px" }}><strong>{name(c.employee_id)}</strong><Uid v={who.get(c.employee_id)?.uid} /> asks for <strong>{peso(c.requested_cents)}</strong>
                      <span className="small muted"> · {peso(c.per_cutoff_cents)} {DEDUCT_ON_SHORT[c.deduct_on]}</span></p>
                    {c.reason && <p className="small" style={{ margin: "0 0 4px" }}>“{c.reason}”</p>}
                    <p className={`small ${over ? "" : "muted"}`} style={{ margin: "0 0 8px", color: over ? "var(--warn)" : undefined }}>
                      1 month basic pay: {lim == null ? "no pay rate saved" : peso(lim)}{c.owed_cents > 0 ? ` · still owes ${peso(c.owed_cents)}` : ""}{over ? " · over the usual most" : ""}
                    </p>
                    <DecideForm id={c.id} amount={c.requested_cents} per={c.per_cutoff_cents} on={c.deduct_on} self={c.employee_id === me?.id} />
                  </div>
                );
              })}
              {skipWaiting.map((s) => (
                <div key={s.id} className="leave-review">
                  <p style={{ margin: "0 0 4px" }}><strong>{name(s.employee_id)}</strong> asks to skip the cash advance deduction on the <strong>{payslipName(s.period_start)}</strong></p>
                  {s.reason && <p className="small" style={{ margin: "0 0 4px" }}>“{s.reason}”</p>}
                  <p className="small muted" style={{ margin: "0 0 8px" }}>Still owes {peso(owedBy(s.employee_id))}</p>
                  <DecideSkipForm id={s.id} self={s.employee_id === me?.id} />
                </div>
              ))}
            </div>

            {toGive.length > 0 && (
              <div className="card">
                <h2>To hand over ({toGive.length})</h2>
                <p className="muted small" style={{ marginTop: 0 }}>Approved is not given. Record the money once it is handed over or transferred; the person then confirms the amount.</p>
                {toGive.map((c) => (
                  <div key={c.id} className="leave-review">
                    <p style={{ margin: "0 0 4px" }}><strong>{name(c.employee_id)}</strong> · approved <strong>{peso(c.approved_cents)}</strong>
                      <span className="small muted"> · {peso(c.per_cutoff_cents)} {DEDUCT_ON_SHORT[c.deduct_on]}</span>{" "}
                      <span className={`pill ${STATE_TEXT[c.state][1]}`}>{STATE_TEXT[c.state][0]}</span></p>
                    {c.state === "DISPUTED" && <p className="notice warn small" style={{ margin: "4px 0 8px" }}>They said: “{c.dispute_note}” (you recorded {peso(c.given_cents)}). Record the right amount.</p>}
                    <GiveForm id={c.id} amount={c.given_cents ?? c.approved_cents ?? 0} today={today} firstOptions={upcoming.map(opt)} self={c.employee_id === me?.id} />
                    <div style={{ marginTop: 8 }}><SmallButton action="cancel" id={c.id} label="Cancel this cash advance" confirm="Cancel this cash advance? They will be told." /></div>
                  </div>
                ))}
              </div>
            )}

            {toConfirm.length > 0 && (
              <div className="card">
                <h2>Waiting for staff to confirm ({toConfirm.length})</h2>
                <ul className="plain-list">
                  {toConfirm.map((c) => (
                    <li key={c.id}>
                      <span><strong>{name(c.employee_id)}</strong> · {peso(c.given_cents)} given {longDate(c.given_on)} <span className="small muted">· deductions start once they confirm</span></span>
                      <span className={`pill ${STATE_TEXT[c.state][1]}`}>{STATE_TEXT[c.state][0]}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="card">
              <h2>Paying back ({active.length})</h2>
              {active.length === 0 && <p className="muted small" style={{ margin: 0 }}>No cash advances being paid back.</p>}
              {active.map((c) => (
                <div key={c.id} className="leave-review">
                  <CaItem c={c} pays={pays} today={today} who={name(c.employee_id)} uid={who.get(c.employee_id)?.uid} skips={skips} />
                  <ManageTools id={c.id} employee={c.employee_id} per={c.per_cutoff_cents} on={c.deduct_on} balance={caBalance(c, pays)} today={today}
                    periods={upcoming.map(opt)} active />
                </div>
              ))}
            </div>

            <AddPanel title="Add a cash advance for someone" hint="When they asked in person">
              <AddForm staff={staffList} />
            </AddPanel>

            <div className="card">
              <h2>SSS loans (not deducted yet)</h2>
              <p className="muted small" style={{ marginTop: 0 }}>SSS loan deductions wait for Accounting to confirm the amounts. Until then, the payslips of these staff say the SSS loan was not deducted and is pending confirmation.</p>
              {loans.length === 0 && <p className="muted small">None.</p>}
              <ul className="plain-list">
                {loans.map((l) => (
                  <li key={l.id}>
                    <span><strong>{name(l.employee_id)}</strong>{l.amount_cents != null && <span className="small muted"> · {peso(l.amount_cents)} in the payroll file</span>}
                      <span className="small muted"> · note on the {l.schedule === "FIRST" ? "15th" : l.schedule === "SECOND" ? "end-of-month" : "15th and end-of-month"} payslip</span></span>
                    <SmallButton action="endSss" id={l.id} label="Remove" confirm="Remove the SSS loan note for this person?" />
                  </li>
                ))}
              </ul>
              <AddPanel title="Add an SSS loan note" hint="Not deducted">
                <SssForm staff={staffList} />
              </AddPanel>
            </div>

            {closed.length > 0 && (
              <details className="card">
                <summary><strong>Closed ({closed.length})</strong> <span className="small muted">Fully paid, declined or cancelled</span></summary>
                {closed.map((c) => <CaItem key={c.id} c={c} pays={pays} today={today} who={name(c.employee_id)} uid={who.get(c.employee_id)?.uid} />)}
              </details>
            )}
            <p className="small muted">Deductions show on the draft payslips in <Link href="/payroll">Payroll</Link> and are saved as paid when the payroll is finalized.</p>
          </>
        )}
        {/* ---------- Their own (staff first; for management under Mine) ---------- */}
        {mineBlock}
        {!me && !mgmt && <div className="notice info">Your login isn&apos;t linked to a staff record yet. Ask the GM.</div>}

      </main>
    </>
  );
}
