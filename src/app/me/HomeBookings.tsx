import { HomeVisit, type HomeBooking } from "./HomeVisit";
import type { VisitReview } from "@/lib/visitDetails";
import Link from "next/link";
import { LiveBookings } from "../bookings/LiveBookings";
import type { requireAccess } from "@/lib/access";
import { bookingBranches } from "@/lib/bookingBranches";

type Db = Awaited<ReturnType<typeof requireAccess>>["supabase"];
/** Today's bookings at every branch, names for "Arrived by Ana", and (for CSRs, owners, the GM) the follow-up count. */
export async function loadHomeBookings(supabase: Db, today: string, booker: boolean) {
  const [{ data: bk }, { data: ppl }, { count }, allowed] = await Promise.all([
    supabase.from("bookings").select("id, branch_id, client_name, waiver_name, services, appointment_time, status, status_by, status_at, booked_on, appointment_date, updated_at, csr_employee_id")
      .eq("appointment_date", today).order("appointment_time", { ascending: true, nullsFirst: false }).order("created_at").limit(300),
    supabase.rpc("chat_people"),
    booker ? supabase.from("bookings").select("id", { count: "exact", head: true }).in("status", ["UNRESPONSIVE", "NO_SHOW"]) : Promise.resolve({ count: 0 }),
    booker ? Promise.resolve(null) : bookingBranches(supabase), // v1.3.0 (update-0116): only today's time-in branch for clinic staff
  ]);
  if (!bk) return null; // bookings not set up (before update-0040) or not readable
  const who = ppl;
  // v0.106.6: which bookings already have their sale in the Service log (linked entry), with its SL number.
  const rows = bk as HomeBooking[];
  const ids = rows.map(r => r.id);
  const updates = rows.filter(r => r.status_at).map(r => r.id);
  const bookers = [...new Set(rows.flatMap(r => r.csr_employee_id ? [r.csr_employee_id] : []))];
  const [{ data: linked }, { data: snapshots }, { data: staff }] = await Promise.all([
    ids.length ? supabase.from("service_logs").select("booking_id, log_no, merged_into").in("booking_id", ids).neq("state", "REJECTED") : { data: [] },
    updates.length ? supabase.rpc("visit_updates", { p_ids: updates }) : { data: {} },
    bookers.length ? supabase.from("employees").select("id, full_name").in("id", bookers) : { data: [] },
  ]);
  const names = Object.fromEntries(((staff ?? []) as { id: string; full_name: string }[]).map(e => [e.id, e.full_name]));
  const reviews = (snapshots ?? {}) as Record<string, VisitReview>;
  const sold: Record<string, string> = {};
  for (const l of (linked ?? []) as { booking_id: string; log_no: string | null; merged_into: string | null }[]) if (!sold[l.booking_id] || !l.merged_into) sold[l.booking_id] = l.log_no ?? "logged";
  return { rows, reviews, names, who, toFollow: count ?? 0, sold, allowed };
}

const toCome = (l: HomeBooking[]) => l.filter((r) => r.status === "BOOKED" || r.status === "CONFIRMED" || r.status === "ARRIVING").length;

/** CHRIS Nov 26: the live Bookings board sits on Home right after Today so far. It updates by itself (update-0081). */
export function HomeBookings({ rows: loaded, branches: listed, who, reviews, names, toFollow, sold = {}, markable = [], loggable = [], mine, allowed = null }: {
  reviews?: Record<string, VisitReview>; names?: Record<string, string>;
  rows: HomeBooking[]; branches: { id: string; name: string; code?: string }[]; who: Record<string, string>; toFollow: number;
  sold?: Record<string, string>; markable?: string[]; loggable?: string[];
  /** v1.3.0 (CHRIS Dec 3, update-0116): the branches this person may see (null = every branch, empty = not timed in yet). */
  allowed?: string[] | null;
  /** UX-07 (Nov 30): the staff member's own branch. It goes first and open; the other branches fold to one line. */
  mine?: string | null;
}) {
  const allBranches = allowed === null ? listed : listed.filter((b) => allowed.includes(b.id));
  // The database already limits what staff read; this also limits View as, which reads with the owner's access.
  const rows = allowed === null ? loaded : loaded.filter((r) => allowed.includes(r.branch_id));
  const own = mine && allBranches.some((b) => b.id === mine) ? mine : null;
  const branches = own ? [...allBranches.filter((b) => b.id === own), ...allBranches.filter((b) => b.id !== own)] : allBranches;
  const n = (s: string) => rows.filter((r) => r.status === s).length;
  const waiting = toCome(rows);
  const unlogged = rows.filter((r) => (r.status === "ARRIVED" || r.status === "DONE") && !sold[r.id]).length;
  return (
    <div className="card">
      <div className="card-head">
        <h2 className="title-row">Bookings today <LiveBookings /></h2>
        <Link className="small" href="/bookings">Bookings →</Link>
      </div>
      {/* UX-08 (Nov 30): one chip per count that isn't zero ("booked" always shows); "arrived, sale not logged" stays red. */}
      <p className="hb-chips small" style={{ margin: "0 0 10px" }}>
        {([
          [rows.length, "booked", "", true],
          [waiting, "still to come", ""],
          [n("ARRIVING"), "arriving", ""],
          [unlogged, "arrived, sale not logged", "arr-bad"],
          [Object.keys(sold).filter((id) => rows.some((r) => r.id === id)).length, "sale logged", ""],
          [n("NO_SHOW"), "did not arrive", ""],
          [n("UNRESPONSIVE"), "unresponsive", ""],
          [n("CANCELLED"), "cancelled", ""],
        ] as [number, string, string, boolean?][]).filter(([c, , , always]) => always || c > 0).map(([c, label, cls]) => (
          <span key={label} className={`hb-chip${cls ? ` ${cls}` : ""}`}>{c} {label}</span>
        ))}
        {toFollow > 0 && <Link className="hb-chip" href="/bookings/followups">{toFollow} to follow up</Link>}
      </p>
      {allowed !== null && allBranches.length === 0
        ? <p className="muted" style={{ margin: 0 }}>Time in first to see today&apos;s bookings at your branch. <Link href="/time">Time in ›</Link></p>
        : rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>No bookings for today yet.</p> : (
        <div className="glance-branches home-bookings">
          {branches.map((b) => {
            const list = rows.filter((r) => r.branch_id === b.id);
            const folded = own !== null && b.id !== own;
            const Box = folded ? "details" : "div";
            return (
              <Box key={b.id} className={`glance-branch${folded ? " hb-fold" : ""}`}>
                {/* CHRIS Nov 26 (v0.82.1): a bold band per branch so each list is easy to tell apart. */}
                {folded ? (
                  <summary className="hb-branch">
                    <span className="hb-branch-name">{b.name}</span>
                    <span className="hb-branch-count">{list.length} {list.length === 1 ? "booking" : "bookings"} <span className="hb-fold-mark" aria-hidden>▾</span></span>
                  </summary>
                ) : (
                  <Link className="hb-branch" href={`/bookings?b=${b.code ?? ""}`}>
                    <span className="hb-branch-name">{b.name}</span>
                    <span className="hb-branch-count">{list.length} {list.length === 1 ? "booking" : "bookings"}</span>
                  </Link>
                )}
                {folded && <Link className="small hb-fold-open" href={`/bookings?b=${b.code ?? ""}`}>Open {b.name} on Bookings ›</Link>}
                {list.length > 0 && <span className="small muted hb-branch-sum">{toCome(list)} to come · {list.filter((r) => (r.status === "ARRIVED" || r.status === "DONE") && !sold[r.id]).length} arrived, sale not logged · {list.filter((r) => sold[r.id]).length} sale logged</span>}
                {list.length === 0 ? <span className="small muted">No bookings</span> : list.map((r) => (
                  <HomeVisit key={r.id} row={r} code={b.code} sale={sold[r.id]} who={who} reviews={reviews}
                    bookedBy={r.csr_employee_id ? names?.[r.csr_employee_id] : "Owner / GM"}
                    canMark={markable.includes(r.branch_id)} canLog={loggable.includes(r.branch_id)} />
                ))}
              </Box>
            );
          })}
        </div>
      )}
    </div>
  );
}
