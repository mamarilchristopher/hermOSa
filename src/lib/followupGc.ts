/** v1.2.0 (CHRIS Dec 3): the post for the CSR team group chat listing every unresponsive client to follow up,
 *  grouped by branch in the GC's own branch names. Used by "Copy follow-up text for GC" on Bookings and Sales follow-ups. */
export type FollowUpGcRow = { client_name: string; contact: string | null; services: string; appointment_date: string; branch_id: string };

const GC_NAME: Record<string, string> = { QC_MAIN: "MAIN", FAIRVIEW: "FAIRVIEW", STA_MARIA: "SMB", MARIKINA: "MARIKINA" };
const mdy = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}/${d.slice(2, 4)}`;

export function followUpGcText(rows: FollowUpGcRow[], branches: { id: string; code: string; name: string }[]): string {
  const lines = ["Hi guys, here are unresponsive clients as of today, please do a followup:", ""];
  const ORDER = ["QC_MAIN", "FAIRVIEW", "STA_MARIA", "MARIKINA"]; // the clinic order CHRIS uses
  const rank = (c: string) => (ORDER.indexOf(c) + 1 || 99);
  for (const b of [...branches].sort((x, y) => rank(x.code) - rank(y.code))) {
    const list = rows.filter((r) => r.branch_id === b.id);
    if (!list.length) continue;
    lines.push(GC_NAME[b.code] ?? b.name.toUpperCase(), "----------");
    for (const r of list) lines.push(`${r.contact ?? "no number"} ${r.client_name}`, `${r.services} · was booked ${mdy(r.appointment_date)}`, "----------");
    lines.push("");
  }
  lines.push("Thanks");
  return lines.join("\n");
}
