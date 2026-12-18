/** Cash advances (v1.21.0, update-0136, CHRIS Dec 13 2026). Shared by the Cash advance page, payslips and profiles. */
import { longDate, periodLabel, peso } from "./payroll";

export type CaState = "PENDING" | "APPROVED" | "DECLINED" | "CANCELLED" | "GIVEN" | "DISPUTED" | "ACTIVE" | "PAID";
export type DeductOn = "FIRST" | "SECOND" | "BOTH";
export type CashAdvance = {
  id: string; employee_id: string; state: CaState; requested_cents: number; reason: string | null;
  limit_cents: number | null; owed_cents: number; requested_at: string;
  approved_cents: number | null; decided_at: string | null; decision_note: string | null;
  per_cutoff_cents: number; deduct_on: DeductOn; start_period: string | null;
  given_cents: number | null; given_on: string | null; given_method: "CASH" | "TRANSFER" | null; given_note: string | null;
  confirmed_at: string | null; dispute_note: string | null; paid_before_cents: number; legacy: boolean; closed_at: string | null;
};
export type CaPayment = { id: string; cash_advance_id: string; kind: "PAYSLIP" | "CASH"; amount_cents: number; paid_on: string; payslip_id: string | null; note: string | null };
export type CaSkip = { id: string; employee_id: string; period_start: string; state: "PENDING" | "APPROVED" | "DECLINED" | "CANCELLED"; reason: string | null; decision_note: string | null; requested_at: string };

export const CA_COLS = "id, employee_id, state, requested_cents, reason, limit_cents, owed_cents, requested_at, approved_cents, decided_at, decision_note, per_cutoff_cents, deduct_on, start_period, given_cents, given_on, given_method, given_note, confirmed_at, dispute_note, paid_before_cents, legacy, closed_at";

/** Numbers come back from Postgres bigint as strings. */
export function shapeCa(r: Record<string, unknown>): CashAdvance {
  const n = (v: unknown) => (v == null ? null : Number(v));
  const c = r as unknown as CashAdvance;
  return { ...c, requested_cents: Number(c.requested_cents), limit_cents: n(c.limit_cents), owed_cents: Number(c.owed_cents ?? 0),
    approved_cents: n(c.approved_cents), per_cutoff_cents: Number(c.per_cutoff_cents), given_cents: n(c.given_cents), paid_before_cents: Number(c.paid_before_cents ?? 0) };
}

export const DEDUCT_ON_TEXT: Record<DeductOn, string> = {
  FIRST: "15th payslip only", SECOND: "End-of-month payslip only", BOTH: "Both payslips (15th and end of month)",
};
export const DEDUCT_ON_SHORT: Record<DeductOn, string> = { FIRST: "every 15th", SECOND: "every end of month", BOTH: "every payday" };

export const STATE_TEXT: Record<CaState, [string, "STAGED" | "PUBLISHED" | "REVERSED" | ""]> = {
  PENDING: ["Waiting for approval", "STAGED"], APPROVED: ["Approved, to hand over", "STAGED"], DECLINED: ["Not approved", "REVERSED"],
  CANCELLED: ["Cancelled", "REVERSED"], GIVEN: ["Handed over, to confirm", "STAGED"], DISPUTED: ["Amount not confirmed", "REVERSED"],
  ACTIVE: ["Paying back", "PUBLISHED"], PAID: ["Fully paid", ""],
};

/** What is still owed (mirror of private.ca_balance). */
export function caBalance(c: CashAdvance, payments: CaPayment[]) {
  if (c.given_cents == null) return 0;
  const paid = payments.filter((p) => p.cash_advance_id === c.id).reduce((t, p) => t + Number(p.amount_cents), 0);
  return Math.max(0, c.given_cents - c.paid_before_cents - paid);
}

/** Start day of the cutoff holding d (YYYY-MM-DD). */
export const cutoffStart = (d: string) => `${d.slice(0, 8)}${Number(d.slice(8, 10)) <= 15 ? "01" : "16"}`;
/** Start day of the cutoff after the one holding d. */
export function nextCutoff(d: string) {
  const s = cutoffStart(d);
  if (s.endsWith("01")) return `${s.slice(0, 8)}16`;
  const y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7));
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}
/** Payday of a cutoff (the 15th or the month's last day), as YYYY-MM-DD. */
export function paydayIso(periodStart: string) {
  const y = Number(periodStart.slice(0, 4)), m = Number(periodStart.slice(5, 7));
  const d = periodStart.endsWith("01") ? 15 : new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${periodStart.slice(0, 8)}${String(d).padStart(2, "0")}`;
}
export const payslipName = (periodStart: string) => `${periodLabel(periodStart)} payslip`;

/** Does this payday deduct for this cash advance? */
export const deductsOn = (on: DeductOn, periodStart: string) => on === "BOTH" || (on === "FIRST") === periodStart.endsWith("01");

/** The next payslip that will take a deduction, from the cutoff holding `from` on. */
export function nextDeduction(c: CashAdvance, from: string) {
  let p = cutoffStart(from);
  if (c.start_period && c.start_period > p) p = c.start_period;
  for (let i = 0; i < 3 && !deductsOn(c.deduct_on, p); i++) p = nextCutoff(p);
  return p;
}

/** Payslip notes (update-0136): cash advance summary per cash advance and the SSS loan note. */
export type PayslipNote =
  | { kind: "CA"; cash_advance: string; date: string; total: number; deducted: number; balance: number; skipped: boolean; short?: boolean }
  | { kind: "SSS"; text: string };

export function noteText(n: PayslipNote): string {
  if (n.kind === "SSS") return n.text;
  const head = `Cash advance of ${longDate(n.date)}: ${peso(n.total)}`;
  if (n.skipped) return `${head}. No deduction on this payslip (skip approved). Balance: ${peso(n.balance)}.`;
  return `${head}. Deducted now: ${peso(n.deducted)}${n.short ? " (only what the net pay allowed)" : ""}. Balance left: ${peso(n.balance)}.`;
}
