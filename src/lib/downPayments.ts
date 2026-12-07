// update-0123 (CHRIS Dec 7): one "Downpayment" item with "Down payment for <service>". The client's unused down payment
// comes off their later bill (any service): the service day declares bill minus DP, the commission is on the full bill.

/** An unused down payment, as open_down_payments() returns it. */
export type OpenDp = { id: string; client: string; cents: number; date: string; branch_id: string; log_no: string | null; state: string; for_id: string | null; for_name: string | null };

/** Same client? Lower case, accents and everything but letters and digits removed (same as private.dp_name_key). */
export const dpKey = (name: string | null | undefined) =>
  (name ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** The client's unused down payments that can come off a sale on this day (paid on or before it). */
export function dpFor(list: OpenDp[], client: string, day: string): OpenDp[] {
  const k = dpKey(client);
  if (k.length < 4) return [];
  return list.filter((d) => dpKey(d.client) === k && d.date <= day);
}

/** "Dec 2" */
export const dpDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });

/** The price note saved on the sale: "After ₱1,000 DP (Dec 2)", after any reason typed for a different price. */
export function dpNote(dps: { cents: number; date: string }[], typed?: string | null, php: (c: number) => string = (c) => `₱${(c / 100).toLocaleString("en-PH")}`): string {
  const sum = dps.reduce((s, d) => s + d.cents, 0);
  const days = [...new Set(dps.map((d) => dpDay(d.date)))].join(", ");
  const note = `After ${php(sum)} DP (${days})`;
  const t = (typed ?? "").trim();
  return (t && !t.includes(note) ? `${t} · ${note}` : note).slice(0, 300);
}
