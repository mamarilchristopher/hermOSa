/** Sales log (CHRIS Dec 7): Service log entries grouped by date of service, newest day first. Money in centavos. */
export type LogRow = { id: string; log_no: string | null; service_date: string; branch_id: string | null; client_name: string | null;
  amount_paid_cents: number | string; state: string; session_no: number | null; created_at: string; merged_into?: string | null; service_id?: string | null; services: { name: string } | null };
export type Day = { date: string; approved: number; waiting: number; entries: LogRow[]; byBranch: { id: string; approved: number }[] };

export function groupByDay(rows: LogRow[]): Day[] {
  const days = new Map<string, Day>();
  for (const r of rows) {
    if (r.state === "REJECTED") continue;
    const d = days.get(r.service_date) ?? { date: r.service_date, approved: 0, waiting: 0, entries: [], byBranch: [] };
    const cents = Number(r.amount_paid_cents ?? 0);
    if (r.state === "APPROVED") {
      d.approved += cents;
      const id = r.branch_id ?? "";
      const b = d.byBranch.find((x) => x.id === id) ?? (d.byBranch.push({ id, approved: 0 }), d.byBranch[d.byBranch.length - 1]);
      b.approved += cents;
    } else d.waiting += cents;
    d.entries.push(r);
    days.set(r.service_date, d);
  }
  for (const d of days.values()) d.byBranch.sort((a, b) => b.approved - a.approved);
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export const peso = (cents: number) => `₱${Math.round(cents / 100).toLocaleString("en-US")}`;
