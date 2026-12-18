import Link from "next/link";
import { Uid } from "@/components/Uid";
import { longDate, peso } from "@/lib/payroll";
import { DEDUCT_ON_SHORT, STATE_TEXT, caBalance, nextDeduction, payslipName, type CaPayment, type CaSkip, type CashAdvance } from "@/lib/cashAdvance";
import { SmallButton } from "./Forms";

/** One cash advance: amounts, how it is paid back, and every payment. */
export function CaItem({ c, pays, today, own, who, uid, skips }: { c: CashAdvance; pays: CaPayment[]; today: string; own?: boolean; who?: string; uid?: string | null; skips?: CaSkip[] }) {
  const mine = pays.filter((p) => p.cash_advance_id === c.id);
  const bal = caBalance(c, pays);
  const paid = (c.given_cents ?? 0) - bal;
  const next = c.state === "ACTIVE" && bal > 0 ? nextDeduction(c, today) : null;
  const skipped = next && skips?.some((s) => s.employee_id === c.employee_id && s.period_start === next && s.state === "APPROVED");
  return (
    <div className="ca-item">
      <p style={{ margin: "0 0 4px" }}>
        {who && <><strong>{who}</strong><Uid v={uid} /> · </>}
        <strong>{peso(c.given_cents ?? c.approved_cents ?? c.requested_cents)}</strong>
        <span className="small muted"> · {c.given_on ? `given ${longDate(c.given_on)}` : `asked ${longDate(c.requested_at.slice(0, 10))}`}</span>{" "}
        <span className={`pill ${STATE_TEXT[c.state][1]}`}>{STATE_TEXT[c.state][0]}</span>
      </p>
      {c.given_cents != null && (
        <dl className="kv" style={{ marginTop: 6 }}>
          <dt>Paid back</dt><dd>{peso(paid)}</dd>
          <dt>Balance</dt><dd>{peso(bal)}</dd>
          <dt>Deduction</dt><dd>{peso(c.per_cutoff_cents)} {DEDUCT_ON_SHORT[c.deduct_on]}</dd>
          {next && <><dt>Next deduction</dt><dd>{skipped ? "Skipped: " : ""}{payslipName(next)}</dd></>}
        </dl>
      )}
      {c.state === "PENDING" && own && <div style={{ marginTop: 6 }}><SmallButton action="cancel" id={c.id} label="Withdraw" /></div>}
      {c.state === "DECLINED" && c.decision_note && <p className="small muted" style={{ margin: "4px 0 0" }}>Reason: {c.decision_note}</p>}
      {c.state === "APPROVED" && own && <p className="small muted" style={{ margin: "4px 0 0" }}>Approved {peso(c.approved_cents)}. Management will hand it over; you&apos;ll confirm the amount here.</p>}
      {c.state === "DISPUTED" && <p className="small muted" style={{ margin: "4px 0 0" }}>You said: “{c.dispute_note}”. Management will check and record it again.</p>}
      {(mine.length > 0 || c.paid_before_cents > 0) && (
        <details style={{ marginTop: 6 }}>
          <summary className="small">History ({mine.length + (c.paid_before_cents > 0 ? 1 : 0)})</summary>
          <ul className="plain-list" style={{ marginTop: 6 }}>
            {c.paid_before_cents > 0 && <li><span className="small">Paid before the app (payroll file)</span><span className="small">{peso(c.paid_before_cents)}</span></li>}
            {mine.map((p) => (
              <li key={p.id}>
                <span className="small">{longDate(p.paid_on)} · {p.kind === "PAYSLIP" ? (p.payslip_id ? <Link href={`/payslips/${p.payslip_id}`}>payslip</Link> : "payslip") : "paid in cash"}{p.note ? ` · ${p.note}` : ""}</span>
                <span className="small">{peso(p.amount_cents)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
