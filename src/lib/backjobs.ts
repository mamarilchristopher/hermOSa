/** Backjob tracking (update-0088, CHRIS Nov 27): what needed fixing, and totals per staff, client and service. */
export const BACKJOB_REASONS: { v: string; label: string }[] = [
  { v: "UNEVEN", label: "Uneven / not symmetric" },
  { v: "THREAD", label: "Thread showing or loose" },
  { v: "SWELLING", label: "Swelling or bruising" },
  { v: "REACTION", label: "Skin reaction" },
  { v: "FADED", label: "Result faded early" },
  { v: "NOT_SATISFIED", label: "Client not satisfied" },
  { v: "OTHER", label: "Other" },
];
export const reasonText = (v: string | null | undefined) => BACKJOB_REASONS.find((r) => r.v === v)?.label ?? "Not given";

/** Same client = same name, ignoring case and extra spaces (the Service log has no client IDs). */
export const clientKey = (name: string | null | undefined) => (name ?? "").trim().replace(/\s+/g, " ").toLowerCase();

export type BackjobRow = { id: string; date: string; client: string; serviceId: string; staffId: string | null; reason: string | null };
export type Tally = { key: string; count: number; reasons: Record<string, number>; last: string };

/** Count backjobs by a key (staff, client, service), most first; ties go to the most recent. */
export function tally(rows: BackjobRow[], keyOf: (r: BackjobRow) => string | null): Tally[] {
  const m = new Map<string, Tally>();
  for (const r of rows) {
    const k = keyOf(r);
    if (!k) continue;
    const t = m.get(k) ?? { key: k, count: 0, reasons: {}, last: "" };
    t.count += 1;
    const why = r.reason ?? "NONE";
    t.reasons[why] = (t.reasons[why] ?? 0) + 1;
    if (r.date > t.last) t.last = r.date;
    m.set(k, t);
  }
  return [...m.values()].sort((a, b) => b.count - a.count || b.last.localeCompare(a.last));
}
/** The most common reason in a tally, as text. */
export function topReason(t: Tally): string {
  const best = Object.entries(t.reasons).filter(([k]) => k !== "NONE").sort((a, b) => b[1] - a[1])[0];
  return best ? reasonText(best[0]) : "";
}
/** Backjob rate: backjobs ÷ paid treatments they led, as a fraction (null under 5 treatments: too few to judge). */
export const rate = (backjobs: number, treatments: number) => (treatments >= 5 ? backjobs / treatments : null);

/**
 * Backjob cases (update-0090, CHRIS Nov 27): one client's issue with one treatment, from first backjob to closing.
 * Stages (update-0125, CHRIS Dec 9): New → Asked to visit clinic → Returned to clinic → Referred to doctor → closed as
 * Refund with quitclaim (with the amount), Resolved / client satisfied, or Client stopped responding. "legacy" stages are
 * from before update-0125: still shown, no longer offered.
 */
export type CaseStage = { v: string; label: string; closed: boolean; tone: "warn" | "neu" | "up" | "down"; step: number; legacy?: boolean };
export const CASE_STATUSES: CaseStage[] = [
  { v: "OPEN", label: "New", closed: false, tone: "down", step: 0 },
  { v: "ASKED_TO_VISIT", label: "Asked to visit clinic", closed: false, tone: "warn", step: 1 },
  { v: "RETURNED", label: "Returned to clinic", closed: false, tone: "warn", step: 2 },
  { v: "REFERRED_DOCTOR", label: "Referred to doctor", closed: false, tone: "warn", step: 3 },
  { v: "REFUND_QUITCLAIM", label: "Refund with quitclaim", closed: true, tone: "neu", step: 4 },
  { v: "RESOLVED", label: "Resolved, client satisfied", closed: true, tone: "up", step: 4 },
  { v: "NO_RESPONSE", label: "Client stopped responding", closed: true, tone: "neu", step: 4 },
  { v: "IN_PROGRESS", label: "Returned to clinic", closed: false, tone: "warn", step: 2, legacy: true },
  { v: "REFUNDED", label: "Refunded", closed: true, tone: "neu", step: 4, legacy: true },
  { v: "QUITCLAIM", label: "Quitclaim signed", closed: true, tone: "neu", step: 4, legacy: true },
];
/** The stages management can pick. */
export const STAGE_CHOICES = CASE_STATUSES.filter((s) => !s.legacy);
/** The tracker's steps, in order (the last one is whichever way the case closed). */
export const TRACK_STEPS = ["New", "Asked to visit", "Returned", "Referred to doctor", "Closed"];
export const caseStatus = (v: string | null | undefined) => CASE_STATUSES.find((s) => s.v === v) ?? CASE_STATUSES[0];
export const isClosed = (v: string | null | undefined) => caseStatus(v).closed;
/** A refund amount is asked for these stages. */
export const needsRefund = (v: string) => v === "REFUND_QUITCLAIM" || v === "REFUNDED";

export type CaseEvent = { id: string; case_id: string; kind: "TAGGED" | "STAGE" | "RETURN"; stage: string | null; note: string | null;
  refund_cents: number | null; visit_date: string | null; service_log_id: string | null; created_by: string | null; created_at: string };
/** The client's return visits on a case, numbered 1, 2, 3 ... by the day they came (then the order they were logged). */
export function numberVisits<T extends Pick<CaseEvent, "kind" | "visit_date" | "created_at">>(events: T[]): (T & { n: number })[] {
  return events.filter((e) => e.kind === "RETURN")
    .sort((a, b) => (a.visit_date ?? "").localeCompare(b.visit_date ?? "") || a.created_at.localeCompare(b.created_at))
    .map((e, i) => ({ ...e, n: i + 1 }));
}
/** Which tracker steps a case has reached: every stage in its history, plus where it is now (and Returned once it has a visit). */
export function stepsReached(status: string, events: Pick<CaseEvent, "kind" | "stage">[]): Set<number> {
  const out = new Set<number>([0, caseStatus(status).step]);
  for (const e of events) {
    if (e.kind === "RETURN") out.add(2);
    if (e.kind === "STAGE" && e.stage) out.add(caseStatus(e.stage).step);
  }
  return out;
}

/** v1.13.1 (CHRIS Dec 9: "only CMAs get backjobs"): the Backjob log lists CMAs and Senior CMAs (by position title). */
export const isCma = (position: string | null | undefined) => /\bcma\b/i.test(position ?? "");

/** Every employee with their cases (CHRIS Dec 9: "each employee should have an entry ... no backjobs = empty space"). Most
 *  open cases first, then most cases, then by name; people without cases keep their place at the end, by name. */
export function casesByEmployee<C extends { staff_id: string | null; status: string }>(people: { id: string; name: string }[], cases: C[]) {
  const list = people.map((p) => {
    const mine = cases.filter((c) => c.staff_id === p.id);
    return { ...p, cases: mine, open: mine.filter((c) => !isClosed(c.status)).length };
  });
  return list.sort((a, b) => b.open - a.open || b.cases.length - a.cases.length || a.name.localeCompare(b.name));
}
/** Whole days between two YYYY-MM-DD dates (0 when the same day or reversed). */
export function daysBetween(from: string, to: string): number {
  const d = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
  return Number.isFinite(d) && d > 0 ? d : 0;
}
/** Open cases first (oldest first: they have waited longest), then closed ones, most recently closed first. */
export function sortCases<T extends { status: string; opened_on: string; closed_on: string | null }>(cases: T[]): T[] {
  return [...cases].sort((a, b) => {
    const ca = isClosed(a.status), cb = isClosed(b.status);
    if (ca !== cb) return ca ? 1 : -1;
    return ca ? (b.closed_on ?? "").localeCompare(a.closed_on ?? "") : a.opened_on.localeCompare(b.opened_on);
  });
}
