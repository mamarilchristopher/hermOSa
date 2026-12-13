"use client";
import { useActionState, useState, type ReactNode } from "react";
import { pick } from "@/lib/decision";
import { peso } from "@/lib/payroll";
import {
  addCashAdvance, cancelCa, confirmCashAdvance, decideCashAdvance, decideSkip, endSssLoan, giveCashAdvance, recordPayment,
  requestCashAdvance, requestSkip, saveSssLoan, setTerms, skipCutoff, type CaState,
} from "./actions";

type Action = (prev: CaState, fd: FormData) => Promise<CaState>;
const php = (c: number | null | undefined) => (c == null ? "" : String(c / 100));

function Msg({ s }: { s: CaState }) {
  if (s?.error) return <div className="notice error field">{s.error}</div>;
  if (s?.ok) return <div className="notice ok field">{s.ok}</div>;
  return null;
}

function DeductOnSelect({ value, name = "deduct_on", label = "Deduct on" }: { value?: string; name?: string; label?: string }) {
  return (
    <label className="field half">{label}
      <select name={name} defaultValue={value ?? "BOTH"}>
        <option value="BOTH">Both payslips (15th and end of month)</option>
        <option value="FIRST">15th payslip only</option>
        <option value="SECOND">End-of-month payslip only</option>
      </select>
    </label>
  );
}

/** Staff: ask for a cash advance. Shows the usual most (1 month basic pay) and warns above it. */
export function RequestForm({ limit, owed }: { limit: number | null; owed: number }) {
  const [s, action, pending] = useActionState(requestCashAdvance, undefined);
  const [amt, setAmt] = useState("");
  const cents = Math.round(Number(amt.replace(/[,₱\s]/g, "")) * 100) || 0;
  const room = limit == null ? null : Math.max(0, limit - owed);
  const over = room != null && cents > room;
  if (s?.ok) return <div className="notice ok">{s.ok}</div>;
  return (
    <form action={action} className="field-grid">
      <Msg s={s} />
      <p className="field small muted" style={{ margin: 0 }}>
        {limit == null ? "Your pay rate isn't saved yet, so management will check the amount." :
          <>Usual most: <strong>{peso(limit)}</strong> (1 month of basic pay){owed > 0 && <>, less the {peso(owed)} you still owe = <strong>{peso(room)}</strong></>}. You can ask for more; management decides.</>}
      </p>
      <label className="field half">Amount (₱)<input name="amount" inputMode="decimal" required placeholder="e.g. 5000" value={amt} onChange={(e) => setAmt(e.target.value)} /></label>
      <label className="field half">Deduct each payslip (₱)<input name="per_cutoff" inputMode="decimal" required placeholder="e.g. 1000" /></label>
      <DeductOnSelect />
      <label className="field">Reason<textarea name="reason" required maxLength={500} rows={2} placeholder="e.g. Tuition for my child" /></label>
      {over && <div className="notice warn field">This is more than the usual most. You can still send it; management will decide.</div>}
      <div className="field row-buttons"><button disabled={pending}>{pending ? "Sending…" : "Send for approval"}</button></div>
    </form>
  );
}

/** Staff: confirm the amount handed over. */
export function ConfirmForm({ id, amount }: { id: string; amount: number }) {
  const [s, action, pending] = useActionState(confirmCashAdvance, undefined);
  const [no, setNo] = useState(false);
  if (s?.ok) return <div className="notice ok">{s.ok}</div>;
  return (
    <form action={action} className="field-grid">
      <Msg s={s} />
      <input type="hidden" name="id" value={id} />
      {no && <label className="field">What did you receive?<input name="note" required maxLength={300} placeholder="e.g. I received ₱4,500, not ₱5,000" /></label>}
      <div className="field row-buttons">
        {no ? (
          <><button onClick={pick("no")} className="danger" disabled={pending}>Send to management</button>
            <button type="button" className="secondary" onClick={() => setNo(false)}>Back</button></>
        ) : (
          <><button onClick={pick("yes")} disabled={pending}>{pending ? "Saving…" : `Yes, I received ${peso(amount)}`}</button>
            <button type="button" className="secondary" onClick={() => setNo(true)}>The amount is different</button></>
        )}
      </div>
    </form>
  );
}

/** Staff: ask to skip a payslip's deduction. */
export function SkipRequestForm({ periods }: { periods: { value: string; label: string }[] }) {
  const [s, action, pending] = useActionState(requestSkip, undefined);
  if (s?.ok) return <div className="notice ok">{s.ok}</div>;
  return (
    <form action={action} className="field-grid">
      <Msg s={s} />
      <label className="field half">Payslip
        <select name="period" defaultValue={periods[0]?.value}>{periods.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>
      </label>
      <label className="field">Reason<input name="reason" required maxLength={300} placeholder="e.g. Hospital bills this month" /></label>
      <p className="field small muted" style={{ margin: 0 }}>The skipped amount isn&apos;t forgiven: your balance stays and is paid back on the next payslips.</p>
      <div className="field row-buttons"><button disabled={pending}>{pending ? "Sending…" : "Ask to skip"}</button></div>
    </form>
  );
}

/** One small button form (withdraw, cancel, remove). */
export function SmallButton({ action, id, label, confirm }: { action: "cancel" | "endSss"; id: string; label: string; confirm?: string }) {
  const [s, run, pending] = useActionState<CaState, FormData>(action === "cancel" ? cancelCa : endSssLoan, undefined);
  if (s?.ok) return <span className="small muted">{s.ok}</span>;
  return (
    <form action={run} style={{ display: "inline" }} onSubmit={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      <button className="secondary small" disabled={pending}>{label}</button>
      {s?.error && <span className="small" style={{ color: "var(--bad)" }}> {s.error}</span>}
    </form>
  );
}

/** Management: approve with amount and deduction, or decline. */
export function DecideForm({ id, amount, per, on, self }: { id: string; amount: number; per: number; on: string; self: boolean }) {
  const [s, action, pending] = useActionState(decideCashAdvance, undefined);
  const [decline, setDecline] = useState(false);
  if (s?.ok) return <div className="notice ok">{s.ok}</div>;
  if (self) return <p className="small muted">Yours: another owner or the GM decides.</p>;
  return (
    <form action={action} className="field-grid">
      <Msg s={s} />
      <input type="hidden" name="id" value={id} />
      {!decline && (
        <>
          <label className="field half">Approved amount (₱)<input name="amount" inputMode="decimal" defaultValue={php(amount)} required /></label>
          <label className="field half">Deduct each payslip (₱)<input name="per_cutoff" inputMode="decimal" defaultValue={php(per)} required /></label>
          <DeductOnSelect value={on} />
        </>
      )}
      <label className="field">{decline ? "Why not?" : "Note (optional)"}<input name="note" maxLength={300} required={decline} /></label>
      <div className="field row-buttons">
        {decline ? (
          <><button onClick={pick("decline")} className="danger" disabled={pending}>Decline</button>
            <button type="button" className="secondary" onClick={() => setDecline(false)}>Back</button></>
        ) : (
          <><button onClick={pick("approve")} disabled={pending}>{pending ? "Saving…" : "Approve"}</button>
            <button type="button" className="secondary" onClick={() => setDecline(true)}>Decline</button></>
        )}
      </div>
    </form>
  );
}

/** Management: record the hand-over. */
export function GiveForm({ id, amount, today, firstOptions, self }: { id: string; amount: number; today: string; firstOptions: { value: string; label: string }[]; self: boolean }) {
  const [s, action, pending] = useActionState(giveCashAdvance, undefined);
  if (s?.ok) return <div className="notice ok">{s.ok}</div>;
  if (self) return <p className="small muted">Yours: another owner or the GM records it.</p>;
  return (
    <form action={action} className="field-grid">
      <Msg s={s} />
      <input type="hidden" name="id" value={id} />
      <label className="field half">Amount handed over (₱)<input name="amount" inputMode="decimal" defaultValue={php(amount)} required /></label>
      <label className="field half">Day given<input type="date" name="given_on" defaultValue={today} max={today} required /></label>
      <label className="field half">How
        <select name="method" defaultValue="CASH"><option value="CASH">Cash, handed over</option><option value="TRANSFER">Transfer (bank or e-wallet)</option></select>
      </label>
      <label className="field half">First deduction
        <select name="first" defaultValue=""><option value="">Next payslip after the day given</option>{firstOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
      </label>
      <label className="field">Note (optional)<input name="note" maxLength={300} placeholder="e.g. Reference no., who handed it over" /></label>
      <div className="field row-buttons"><button disabled={pending}>{pending ? "Saving…" : "Record hand-over"}</button></div>
    </form>
  );
}

/** Management: change deduction, skip a payslip, or record a cash payment, in one place per cash advance. */
export function ManageTools({ id, employee, per, on, balance, today, periods, active }: {
  id: string; employee: string; per: number; on: string; balance: number; today: string; periods: { value: string; label: string }[]; active: boolean;
}) {
  const [tool, setTool] = useState<"" | "terms" | "skip" | "pay">("");
  return (
    <div>
      <div className="row-buttons">
        <button type="button" className={tool === "terms" ? "" : "secondary small"} onClick={() => setTool(tool === "terms" ? "" : "terms")}>Change deduction</button>
        {active && <button type="button" className={tool === "skip" ? "" : "secondary small"} onClick={() => setTool(tool === "skip" ? "" : "skip")}>Skip a payslip</button>}
        {active && <button type="button" className={tool === "pay" ? "" : "secondary small"} onClick={() => setTool(tool === "pay" ? "" : "pay")}>Paid in cash</button>}
      </div>
      {tool === "terms" && <Panel action={setTerms} button="Save">
        <input type="hidden" name="id" value={id} />
        <label className="field half">Deduct each payslip (₱)<input name="per_cutoff" inputMode="decimal" defaultValue={php(per)} required /></label>
        <DeductOnSelect value={on} />
        <label className="field half">First deduction from
          <select name="first" defaultValue=""><option value="">Keep as is</option>{periods.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        </label>
      </Panel>}
      {tool === "skip" && <Panel action={skipCutoff} button="Skip this payslip">
        <input type="hidden" name="employee" value={employee} />
        <label className="field half">Payslip
          <select name="period" defaultValue={periods[0]?.value}>{periods.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        </label>
        <label className="field">Note (optional)<input name="note" maxLength={300} placeholder="e.g. Asked in person" /></label>
        <p className="field small muted" style={{ margin: 0 }}>Skips every cash advance of this person on that payslip. The balance stays.</p>
      </Panel>}
      {tool === "pay" && <Panel action={recordPayment} button="Save payment">
        <input type="hidden" name="id" value={id} />
        <label className="field half">Amount paid (₱)<input name="amount" inputMode="decimal" required placeholder={`up to ${peso(balance)}`} /></label>
        <label className="field half">Day paid<input type="date" name="paid_on" defaultValue={today} max={today} required /></label>
        <label className="field">Note (optional)<input name="note" maxLength={300} /></label>
      </Panel>}
    </div>
  );
}

function Panel({ action, button, children }: { action: Action; button: string; children: ReactNode }) {
  const [s, run, pending] = useActionState(action, undefined);
  if (s?.ok) return <div className="notice ok" style={{ marginTop: 10 }}>{s.ok}</div>;
  return (
    <form action={run} className="field-grid" style={{ marginTop: 10 }}>
      <Msg s={s} />
      {children}
      <div className="field row-buttons"><button disabled={pending}>{pending ? "Saving…" : button}</button></div>
    </form>
  );
}

/** Management: decide a skip request. */
export function DecideSkipForm({ id, self }: { id: string; self: boolean }) {
  const [s, action, pending] = useActionState(decideSkip, undefined);
  const [decline, setDecline] = useState(false);
  if (s?.ok) return <div className="notice ok">{s.ok}</div>;
  if (self) return <p className="small muted">Yours: another owner or the GM decides.</p>;
  return (
    <form action={action} className="field-grid">
      <Msg s={s} />
      <input type="hidden" name="id" value={id} />
      {decline && <label className="field">Why not?<input name="note" maxLength={300} required /></label>}
      <div className="field row-buttons">
        {decline ? (
          <><button onClick={pick("decline")} className="danger" disabled={pending}>Decline</button>
            <button type="button" className="secondary" onClick={() => setDecline(false)}>Back</button></>
        ) : (
          <><button onClick={pick("approve")} disabled={pending}>{pending ? "Saving…" : "Approve skip"}</button>
            <button type="button" className="secondary" onClick={() => setDecline(true)}>Decline</button></>
        )}
      </div>
    </form>
  );
}

/** Management: add a cash advance for someone. */
export function AddForm({ staff }: { staff: { id: string; name: string; limit: number | null; owed: number }[] }) {
  const [s, action, pending] = useActionState(addCashAdvance, undefined);
  const [emp, setEmp] = useState("");
  const e = staff.find((x) => x.id === emp);
  return (
    <form action={action} className="field-grid">
      <Msg s={s} />
      <label className="field">Employee
        <select name="employee" required value={emp} onChange={(ev) => setEmp(ev.target.value)}>
          <option value="">Choose…</option>{staff.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      {e && <p className="field small muted" style={{ margin: 0 }}>1 month basic pay: {e.limit == null ? "no pay rate saved" : peso(e.limit)}{e.owed > 0 ? ` · still owes ${peso(e.owed)}` : ""}</p>}
      <label className="field half">Amount (₱)<input name="amount" inputMode="decimal" required /></label>
      <label className="field half">Deduct each payslip (₱)<input name="per_cutoff" inputMode="decimal" required /></label>
      <DeductOnSelect />
      <label className="field">Note (optional)<input name="note" maxLength={300} /></label>
      <div className="field row-buttons"><button disabled={pending}>{pending ? "Saving…" : "Add as approved"}</button></div>
    </form>
  );
}

/** Management: note an SSS loan (not deducted yet). */
export function SssForm({ staff }: { staff: { id: string; name: string }[] }) {
  const [s, action, pending] = useActionState(saveSssLoan, undefined);
  return (
    <form action={action} className="field-grid">
      <Msg s={s} />
      <label className="field half">Employee
        <select name="employee" required defaultValue=""><option value="">Choose…</option>{staff.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      </label>
      <label className="field half">Amount from the payroll file (₱, optional)<input name="amount" inputMode="decimal" /></label>
      <DeductOnSelect name="schedule" label="Payday it would come off" value="FIRST" />
      <label className="field">Note (optional)<input name="note" maxLength={300} /></label>
      <div className="field row-buttons"><button disabled={pending}>{pending ? "Saving…" : "Add note to their payslips"}</button></div>
    </form>
  );
}
