import Link from "next/link";
import { redirect } from "next/navigation";
import { can, requireAccess } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { manilaToday } from "@/lib/dates";
import { CopyForGc, FollowUpForm, type FollowUpMatch } from "../Forms";
import { followUpGcText } from "@/lib/followupGc";
import { LiveBookings } from "../LiveBookings";
import { IconConfetti } from "@/components/Icons";
import { HelpLine } from "@/components/HelpLine";

type Booking = {
  id: string; client_name: string; contact: string | null; platform: string; services: string; appointment_date: string;
  branch_id: string; deposit_cents: number | null; note: string | null; status_note: string | null; status_by: string | null; status_at: string | null; csr_employee_id: string | null;
};
type FollowUp = {
  id: string; booking_id: string; channel: string; outcome: string; old_date: string; new_date: string | null; note: string | null; created_by: string; created_at: string;
  bookings: { client_name: string; branch_id: string; services: string } | null;
  service_log_id?: string | null; service_logs?: { log_no: string | null; service_date: string } | null;
};

const CHANNEL: Record<string, string> = { CALL: "Called", FACEBOOK: "Facebook message", SMS: "Text", OTHER: "Other" };
const OUTCOME: Record<string, [string, string]> = { STILL_UNRESPONSIVE: ["Still unresponsive", "STAGED"], REBOOKED: ["Booked after follow-up", "PUBLISHED"], SERVED: ["Already served", "PUBLISHED"], CANCELLED: ["Cancelled", "REVERSED"] };
const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
const when = (ts: string) => new Date(ts).toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const firstName = (n?: string) => (n ?? "").replace(/^ma\.?\s+/i, "").split(" ")[0];
const peso = (c: number) => `₱${(c / 100).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;

/** Sales follow-ups (update-0081, CHRIS Nov 26): every Unresponsive booking, for the GM (and CSRs, owners) to call or
 *  message again. Each follow-up is logged with its outcome; rebooked ones go back to Bookings on their new date. */
export default async function FollowUpsPage() {
  const { supabase, access, branches } = await requireAccess();
  const allowed = can(access, ["CSR", "OWNER"], null) || can(access, ["MANAGER"], null);
  if (!allowed) redirect("/bookings");
  preloadTopBar(access); // speed: the menu loads alongside this page's data
  const today = manilaToday();
  const month = today.slice(0, 7);
  const since = new Date(Date.parse(`${month}-01T00:00:00+08:00`) - 31 * 86400000).toISOString();
  const [{ data: open, error }, { data: logs, error: logErr }, { data: ppl }] = await Promise.all([
    supabase.from("bookings").select("id, client_name, contact, platform, services, appointment_date, branch_id, deposit_cents, note, status_note, status_by, status_at, csr_employee_id")
      .in("status", ["UNRESPONSIVE", "NO_SHOW"]).order("appointment_date", { ascending: false }).limit(500),
    supabase.from("booking_followups").select("id, booking_id, channel, outcome, old_date, new_date, note, created_by, created_at, service_log_id, bookings(client_name, branch_id, services), service_logs(log_no, service_date)")
      .gte("created_at", since).order("created_at", { ascending: false }).limit(2000),
    supabase.rpc("chat_people"),
  ]);
  const list = (open ?? []) as Booking[];
  // update-0112: Service log entries whose client name matches each booking, suggested when marking Already served.
  const { data: mt } = list.length ? await supabase.rpc("followup_log_matches", { p_bookings: list.map((r) => r.id) }) : { data: [] };
  const matches = new Map<string, FollowUpMatch[]>();
  for (const m of (Array.isArray(mt) ? mt : []) as (FollowUpMatch & { booking_id: string })[]) {
    matches.set(m.booking_id, [...(matches.get(m.booking_id) ?? []), m]);
  }
  const fu = (logs ?? []) as unknown as FollowUp[];
  const who = new Map(((Array.isArray(ppl) ? ppl : []) as { id: string; name: string }[]).map((x) => [x.id, x.name]));
  const bName = new Map(branches.map((b) => [b.id, b.name.replace(/ \(.*\)$/, "")]));
  const manilaDay = (ts: string) => manilaToday(new Date(ts));
  const doneToday = fu.filter((f) => manilaDay(f.created_at) === today);
  const thisMonth = fu.filter((f) => manilaDay(f.created_at).startsWith(month));
  const byPerson = new Map<string, number>();
  for (const f of thisMonth) byPerson.set(f.created_by, (byPerson.get(f.created_by) ?? 0) + 1);
  const forBooking = (id: string) => fu.filter((f) => f.booking_id === id);
  const resolved = fu.filter((f) => f.outcome !== "STILL_UNRESPONSIVE").slice(0, 30);
  const monthLabel = new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-PH", { month: "long", timeZone: "UTC" });

  return (
    <>
      <TopBar access={access} />
      <main>
        <h1 className="title-row">Sales follow-ups <LiveBookings /></h1>
        <HelpLine more={<>Booked after follow-up: the client goes back on Bookings on the new date. Already served: the booking is marked Done on the day they came, and you can link their Service log entry (optional). Each follow-up is counted.</>}>Every client marked Unresponsive or Did not arrive on <Link href="/bookings">Bookings</Link>. Call or message them, then log what happened.</HelpLine>
        {(error || logErr) && <div className="notice info">{(logErr ?? error)?.code === "42P01" ? "The owner needs to run update-0081 in Supabase first." : "Could not load. Try again."}</div>}

        <div className="fu-stats">
          <div className="card stat hero"><div className="label">To follow up</div><div className="value">{list.length}</div><div className="note">unresponsive clients</div></div>
          <div className="card stat"><div className="label">Follow-ups today</div><div className="value">{doneToday.length}</div><div className="note">{doneToday.filter((f) => f.outcome === "REBOOKED").length} booked · {doneToday.filter((f) => f.outcome === "SERVED").length} served</div></div>
          <div className="card stat"><div className="label">{monthLabel} so far</div><div className="value">{thisMonth.length}</div>
            <div className="note">{thisMonth.filter((f) => f.outcome === "REBOOKED").length} booked · {thisMonth.filter((f) => f.outcome === "SERVED").length} served · {thisMonth.filter((f) => f.outcome === "CANCELLED").length} cancelled</div></div>
        </div>
        {byPerson.size > 0 && (
          <p className="small muted">Follow-ups this month: {[...byPerson.entries()].sort((a, b) => b[1] - a[1]).map(([id, n]) => `${who.get(id) ?? "Staff"} ${n}`).join(" · ")}</p>
        )}

        <div className="card">
          <h2 className="title-row">To follow up ({list.length}) {list.length > 0 && <CopyForGc text={followUpGcText(list, branches)} label="Copy follow-up text for GC" />}</h2>
          {list.length === 0 && <p className="muted small" style={{ margin: 0 }}>Nobody to follow up. <IconConfetti className="ic-lead" /></p>}
          {list.map((r) => {
            const h = forBooking(r.id);
            return (
              <div key={r.id} className="fu-row">
                <p style={{ margin: "0 0 2px" }}>
                  <strong>{r.client_name}</strong>{" "}
                  {r.contact ? <a className="small" href={`tel:${r.contact.replace(/\s/g, "")}`}>{r.contact}</a> : <span className="small muted">no number</span>}{" "}
                  <span className={`pill ${h.length ? "STAGED" : "REVERSED"}`}>{h.length ? `${h.length} follow-up${h.length === 1 ? "" : "s"}` : "Not followed up yet"}</span>
                </p>
                <p className="small" style={{ margin: "0 0 2px" }}>
                  {r.services} · {bName.get(r.branch_id) ?? "Branch"} · was booked for {fmt(r.appointment_date)}
                  {r.deposit_cents ? ` · DP ${peso(r.deposit_cents)}` : ""}
                  {r.platform !== "FACEBOOK" && ` · booked by ${r.platform.replace("_", "-").toLowerCase()}`}
                </p>
                <p className="small muted" style={{ margin: 0 }}>
                  {r.note && <>“{r.note}” · </>}
                  {r.status_note && <>{r.status_note} · </>}
                  {r.status_by && r.status_at ? `Marked unresponsive by ${firstName(who.get(r.status_by)) || "staff"}, ${when(r.status_at)}` : "Marked unresponsive"}
                </p>
                {h.length > 0 && (
                  <details className="small">
                    <summary>Last: {CHANNEL[h[0].channel]} by {firstName(who.get(h[0].created_by)) || "staff"}, {when(h[0].created_at)}</summary>
                    <ol className="fu-history">
                      {h.slice().reverse().map((f) => <li key={f.id}>{when(f.created_at)} · {CHANNEL[f.channel]} by {who.get(f.created_by) ?? "staff"} · {OUTCOME[f.outcome][0]}{f.note ? ` · ${f.note}` : ""}</li>)}
                    </ol>
                  </details>
                )}
                <FollowUpForm id={r.id} today={today} matches={matches.get(r.id) ?? []} />
              </div>
            );
          })}
        </div>

        {resolved.length > 0 && (
          <div className="card">
            <h2>Recently booked, served or cancelled</h2>
            {resolved.map((f) => (
              <p key={f.id} className="small" style={{ margin: "0 0 6px" }}>
                <span className={`pill ${OUTCOME[f.outcome][1]}`}>{OUTCOME[f.outcome][0]}</span>{" "}
                <strong>{f.bookings?.client_name ?? "Client"}</strong>
                {f.outcome === "REBOOKED" && f.new_date && <> for <Link href={`/bookings?d=${f.new_date}`}>{fmt(f.new_date)}</Link></>}
                {f.outcome === "SERVED" && f.new_date && <> on {fmt(f.new_date)}</>}
                {f.outcome === "SERVED" && f.service_log_id && (
                  <> · <Link href={`/services?date=${f.service_logs?.service_date ?? f.new_date ?? ""}&branch=ALL&entry=${f.service_log_id}#entry-${f.service_log_id}`}>{f.service_logs?.log_no ?? "Service log entry"}</Link></>
                )}
                <span className="muted"> · {f.bookings ? bName.get(f.bookings.branch_id) : ""} · {CHANNEL[f.channel]} by {firstName(who.get(f.created_by)) || "staff"}, {when(f.created_at)}{f.note ? ` · ${f.note}` : ""}</span>
              </p>
            ))}
          </div>
        )}
      </main>
    </>
  );
}
