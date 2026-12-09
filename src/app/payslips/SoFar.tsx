import { peso, periodLabel, shortDate, longDate, ROLE_TEXT, type PayLine, type CommissionItem } from "@/lib/payroll";

/** update-0126 (v1.14.0, CHRIS Dec 10): what public.pay_so_far returns. */
export type SoFar = {
  ok: boolean; no_pay?: boolean; error?: string;
  period_start: string; period_end: string; as_of: string;
  basis?: "MONTHLY" | "DAILY"; rate_cents?: number; daily_rate?: number; half_cents?: number;
  earnings?: PayLine[]; salary_cents?: number; commission_cents?: number; total_cents?: number;
  commissions?: CommissionItem[];
  pending?: { count: number; cents: number }; held?: { count: number; cents: number };
  allowance_cents?: number; cola_cents?: number;
  attendance?: { worked: number; paid_leave: number; unpaid_leave: number; absent: number; scheduled: number };
};

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The current cutoff's running total, laid out like the approved payslip (yellow PAY SLIP band, earnings table). */
export function SoFarCard({ s, name }: { s: SoFar; name: string }) {
  if (!s.ok || s.no_pay || !s.earnings) return null;
  const a = s.attendance ?? { worked: 0, paid_leave: 0, unpaid_leave: 0, absent: 0, scheduled: 0 };
  const adds = [(s.allowance_cents ?? 0) > 0 ? `allowance (${peso(s.allowance_cents)})` : "", (s.cola_cents ?? 0) > 0 ? `COLA (${peso(s.cola_cents)})` : ""].filter(Boolean);
  const ended = s.as_of === s.period_end;
  return (
    <div className="card payslip so-far">
      <div className="payslip-band">RUNNING TOTAL<span className="small"> · {ended ? "cutoff ended" : "so far"}</span></div>
      <div className="payslip-head">
        <div><span className="muted small">Period</span> {periodLabel(s.period_start)}</div>
        <div><span className="muted small">As of</span> {longDate(s.as_of)}{ended ? "" : " (today)"}</div>
        <div><span className="muted small">Employee</span> {name}</div>
        <div><span className="muted small">Rate</span> {peso(s.rate_cents)} {s.basis === "MONTHLY" ? "a month" : "a day"}{s.daily_rate ? ` · ${peso(s.daily_rate)} a day` : ""}</div>
      </div>
      <table className="payslip-table">
        <tbody>
          <tr className="sec"><th colSpan={2}>Earned so far</th></tr>
          {s.earnings.map((l, i) => (
            <tr key={i}><td>{l.label}</td><td className="num">{peso(l.amount)}</td></tr>
          ))}
          {(s.commission_cents ?? 0) === 0 && <tr><td className="muted">Commission (none signed off yet)</td><td className="num">{peso(0)}</td></tr>}
          <tr className="net"><td>Total so far</td><td className="num">{peso(s.total_cents)}</td></tr>
        </tbody>
      </table>
      <p className="small muted">
        Days worked {a.worked} · paid leave {a.paid_leave} · unpaid leave {a.unpaid_leave} · absent {a.absent}
        {s.basis === "MONTHLY" && s.half_cents ? ` · salary for the whole cutoff ${peso(s.half_cents)}` : ""}
      </p>
      {((s.pending?.cents ?? 0) > 0 || (s.held?.cents ?? 0) > 0) && (
        <ul className="so-far-wait small">
          {(s.pending?.cents ?? 0) > 0 && <li><strong>{peso(s.pending!.cents)}</strong> commission waiting for a manager&apos;s sign-off ({plural(s.pending!.count, "service")}). It is added once approved.</li>}
          {(s.held?.cents ?? 0) > 0 && <li><strong>{peso(s.held!.cents)}</strong> commission on hold until the photos and waiver are added ({plural(s.held!.count, "service")}).</li>}
        </ul>
      )}
      <p className="small muted">
        A running total, not your payslip. On payday {adds.length > 0 ? `your ${adds.join(" and ")} ${adds.length > 1 ? "are" : "is"} added, and ` : ""}deductions (SSS, PhilHealth, Pag-IBIG, tax, absences, cash advances) come off. Your final payslip is the official amount.
      </p>
      {(s.commissions?.length ?? 0) > 0 && (
        <details className="so-far-comm">
          <summary className="small"><strong>Commission details ({s.commissions!.length})</strong></summary>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>Service</th><th>Role</th><th className="num so-far-paid">Amount paid</th><th className="num">Commission</th></tr></thead>
              <tbody>
                {s.commissions!.map((c) => (
                  <tr key={c.id}><td>{shortDate(c.date)}</td><td>{c.service}</td><td>{ROLE_TEXT[c.role] ?? c.role}</td><td className="num so-far-paid">{peso(c.paid)}</td><td className="num">{peso(c.amount)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
