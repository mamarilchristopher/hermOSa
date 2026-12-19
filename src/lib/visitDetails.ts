import { visitActor } from "./visitNames";

export type VisitReview = {
  updated: string; status: string; event: string | null; target: string | null; reason: string | null;
  history: { actor: string; at: string; undo: boolean; from: string; to: string }[];
};

export const STATUS: Record<string, [string, string]> = {
  BOOKED: ["Booked", "STAGED"], CONFIRMED: ["Confirmed", "STAGED"], ARRIVING: ["Arriving", "ARRIVING"], ARRIVED: ["Arrived", "PUBLISHED"], DONE: ["Done", "PUBLISHED"],
  NO_SHOW: ["Did not arrive", "REVERSED"], UNRESPONSIVE: ["Unresponsive", "REVERSED"], CANCELLED: ["Cancelled", "REVERSED"],
};

type Row = {
  id: string; branch_id: string; appointment_date: string; updated_at: string;
  status: string; status_at: string | null; status_by: string | null;
};

/** Shared by the full board and Home. Never offer a correction for a stale or moved visit. */
export function visitDetails(r: Row, reviews: Record<string, VisitReview> | null, who: Record<string, string>,
  mark: boolean, logged: boolean, reference = false) {
  const at = (ts: string) => new Date(ts).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" });
  const snapshot = reviews?.[r.id];
  const review = !reference && snapshot?.status === r.status && snapshot.updated === r.updated_at ? snapshot : undefined;
  const undo = mark && !logged && review?.event && review.target ? {
    event: review.event, updated: review.updated, date: r.appointment_date, branch: r.branch_id,
    target: STATUS[review.target][0],
  } : undefined;
  const updated = !reference && r.status_at && r.status_by ? {
    actor: visitActor(who[r.status_by]),
    day: new Date(r.status_at).toLocaleDateString("en-PH", { timeZone: "Asia/Manila", weekday: "short", month: "short", day: "numeric", year: "numeric" }),
    time: at(r.status_at),
  } : undefined;
  const history = review?.history.map(h => {
    const stamp = new Date(h.at).toLocaleDateString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric" });
    return (h.undo ? "Undo · " : "") + (STATUS[h.from]?.[0] ?? h.from) + " → " + (STATUS[h.to]?.[0] ?? h.to)
      + " · " + visitActor(who[h.actor]) + " · " + stamp + ", " + at(h.at);
  });
  return { undo, blocked: review?.reason, history, update: updated };
}
