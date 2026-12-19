import Link from "next/link";
import { VisitTimeline } from "../bookings/VisitTimeline";
import { LogSale, NoShow } from "../bookings/Receive";
import { visitDetails, STATUS, type VisitReview } from "@/lib/visitDetails";

export type HomeBooking = {
  id: string; branch_id: string; client_name: string; waiver_name?: string | null; services: string; appointment_time: string | null;
  appointment_date: string; booked_on: string; updated_at: string; csr_employee_id: string | null;
  status: string; status_by: string | null; status_at: string | null;
};

const time12 = (t: string) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

export function HomeVisit({ row: r, code, sale, canMark, canLog, who, reviews, bookedBy }: {
  row: HomeBooking; code?: string; sale?: string; canMark: boolean; canLog: boolean;
  who: Record<string, string>; reviews?: Record<string, VisitReview>; bookedBy?: string;
}) {
  const client = r.waiver_name ?? r.client_name;
  const focus = `/bookings?b=${code ?? ""}&focus=${r.id}#bk-${r.id}`;
  const arrived = r.status === "ARRIVED" || r.status === "DONE";
  const logHref = !sale && (arrived || r.status === "ARRIVING") && code && canLog
    ? `/services?branch=${code}&booking=${r.id}#add` : null;
  const details = visitDetails(r, reviews ?? null, who, canMark, !!sale);
  const bookingDate = new Date(r.booked_on + "T00:00:00Z").toLocaleDateString("en-PH",
    { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
  return (
    <div className={`booking-row visit-card hb-row${arrived && !sale ? " hb-unlogged" : ""}`}>
      <VisitTimeline {...details} id={r.id} client={client} status={r.status}
        label={STATUS[r.status]?.[0] ?? r.status} sold={!!sale} canMark={canMark} bookingDate={bookingDate} bookedBy={bookedBy}
        title={<div className="visit-name">
          <Link className="booking-client" href={arrived && logHref ? logHref : focus}><strong>{client}</strong></Link>
          {r.appointment_time && <time>{time12(r.appointment_time)}</time>}
        </div>}
        service={<p className="visit-service"><Link className="hb-row-main" href={arrived && logHref ? logHref : focus}>{r.services}</Link></p>}>
        {logHref && <LogSale booking={r.id} href={logHref} linkHref={focus} />}
      </VisitTimeline>
      {sale && <span className="rcv-done small">✓ Sale logged{sale !== "logged" ? " · " + sale : ""}</span>}
      {!sale && arrived && !logHref && <span className="rcv-wait small">Sale not logged yet</span>}
      <div className="visit-foot">
        <Link href={focus}>Details &amp; actions</Link>
        {!sale && canMark && ["BOOKED", "CONFIRMED", "ARRIVING"].includes(r.status) && <NoShow id={r.id} />}
      </div>
    </div>
  );
}
