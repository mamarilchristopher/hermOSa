"use client";
import { useActionState, useEffect, useState } from "react";
import { pick } from "@/lib/decision";
import { addBooking, logFollowUp, setStatus } from "./actions";
import { IconArrowRight, IconCheck, IconCheckCircle, IconPhoneSlash, IconWeek, IconX, IconXCircle } from "@/components/Icons";
import type { ReactNode } from "react";

/** v0.106.9: soft duotone icon on each status button. */
const STATUS_ICON: Record<string, ReactNode> = {
  CONFIRMED: <IconCheck />, ARRIVING: <IconArrowRight />, ARRIVED: <IconCheckCircle />, NO_SHOW: <IconXCircle />, UNRESPONSIVE: <IconPhoneSlash />,
};

export function AddBookingForm({ branches, today, min, max, services }: { branches: { id: string; name: string }[]; today: string; min: string; max: string; services: { name: string; price: number | null }[] }) {
  const [s, action, pending] = useActionState(addBooking, undefined);
  const [dp, setDp] = useState("");
  const [value, setValue] = useState("");
  useEffect(() => { if (s?.ok) { setValue(""); setDp(""); } }, [s]);
  // Picking a service from the price list fills in its price as the expected value (it can still be changed).
  const onService = (v: string) => {
    const hit = services.find((x) => x.name.toLowerCase() === v.trim().toLowerCase());
    if (hit?.price != null) setValue(String(hit.price / 100));
  };
  return (
    // key resets the inputs after each saved booking, so the next one starts clean.
    <form action={action} className="field-grid" key={s?.ok ? s.n : "form"}>
      {s?.error && <div className="notice error field">{s.error}</div>}
      {s?.ok && <div className="notice ok field">{s.ok}</div>}
      <label className="field half">Client name<input name="client" required maxLength={120} autoComplete="off" /></label>
      <label className="field half">Contact number<input name="contact" type="tel" maxLength={40} placeholder="Leave blank if none" autoComplete="off" /></label>
      <label className="field half">Service<input name="services" required maxLength={200} list="booking-services" placeholder="Type to search the price list" onChange={(e) => onService(e.target.value)} /></label>
      <datalist id="booking-services">{services.map((x) => <option key={x.name} value={x.name}>{x.price != null ? `₱${(x.price / 100).toLocaleString("en-PH")}` : ""}</option>)}</datalist>
      <label className="field half">Branch
        <select name="branch" required defaultValue="">
          <option value="" disabled>Choose…</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>
      <label className="field half">Visit date<input type="date" name="date" required defaultValue={today} min={min} max={max} /></label>
      <label className="field half">Time (optional)<input type="time" name="time" /></label>
      <label className="field half">Booked through
        <select name="platform" defaultValue="FACEBOOK">
          <option value="FACEBOOK">Facebook</option><option value="INSTAGRAM">Instagram</option><option value="CALL">Call</option>
          <option value="SMS">Text / Messenger</option><option value="WALK_IN">Walk-in</option><option value="OTHER">Other</option>
        </select>
      </label>
      <label className="field half">Down payment (₱, optional)<input name="dp" inputMode="decimal" value={dp} onChange={(e) => setDp(e.target.value)} placeholder="e.g. 500" /></label>
      <label className="field half">Expected value (₱)<input name="value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Fills in from the price list" /></label>
      <label className="field half">Note (optional)<input name="note" maxLength={300} placeholder="e.g. Marikina chat, call first, around 6 PM" /></label>
      <label className="field check"><input type="checkbox" name="follow_up" /> Follow-up session (FFUP)</label>
      <div className="field row-buttons"><button disabled={pending}>{pending ? "Saving…" : "Add booking"}</button></div>
    </form>
  );
}

/** UX-05: the next steps shown first on a booking card, by its current status (the rest are under "More"). */
const NEXT_STEPS: Record<string, string[]> = {
  BOOKED: ["CONFIRMED", "ARRIVING", "ARRIVED"],
  CONFIRMED: ["ARRIVING", "ARRIVED"],
  ARRIVING: ["ARRIVED", "NO_SHOW"],
  ARRIVED: [],
  DONE: [],
  NO_SHOW: ["RESCHED"],
  UNRESPONSIVE: ["CONFIRMED", "RESCHED"],
  RESCHEDULED: ["CONFIRMED", "ARRIVING"],
  CANCELLED: [],
};

export function StatusForm({ id, status, booker, today }: { id: string; status: string; booker: boolean; today: string }) {
  const [s, action, pending] = useActionState(setStatus, undefined);
  const [resched, setResched] = useState(false);
  const [cancel, setCancel] = useState(false);
  // UX-05 (CHRIS Nov 30): show the likely next steps for this status first; every other status sits under "More".
  const [more, setMore] = useState(false);
  const next = NEXT_STEPS[status] ?? NEXT_STEPS.BOOKED;
  const shows = (v: string) => more || resched || cancel || status === v || next.includes(v);
  const btn = (v: string, label: string) => shows(v) && (
    <button key={v} className={status === v ? "on" : ""} onClick={pick(v)} disabled={pending}>{STATUS_ICON[v]}{label}</button>
  );
  const hidden = ["CONFIRMED", "ARRIVING", "ARRIVED", "NO_SHOW", "UNRESPONSIVE", "RESCHED", "CANCELLED"]
    .filter((v) => (v !== "CONFIRMED" && v !== "CANCELLED") || booker).some((v) => !shows(v));
  return (
    <form action={action} className="booking-actions">
      <input type="hidden" name="id" value={id} />
      <div className="status-pick">
        {booker && btn("CONFIRMED", "Confirmed")}
        {btn("ARRIVING", "Arriving")}
        {btn("ARRIVED", "Arrived")}
        {/* v0.106.6 (CHRIS Nov 28): Done comes only from logging (or linking) the sale, never a tap. */}
        {btn("NO_SHOW", "Did not arrive")}
        {btn("UNRESPONSIVE", "Unresponsive")}
        {shows("RESCHED") && <button type="button" className={resched ? "on" : ""} onClick={() => { setResched(!resched); setCancel(false); }}><IconWeek />Re-sched…</button>}
        {/* CHRIS Nov 27 (update-0094): Cancelled always asks for the client's reason. */}
        {booker && shows("CANCELLED") && <button type="button" className={status === "CANCELLED" || cancel ? "on" : ""} disabled={pending || status === "CANCELLED"}
          onClick={() => { setCancel(!cancel); setResched(false); }}><IconX />Cancelled…</button>}
        {hidden && <button type="button" className="status-more" aria-expanded={false} onClick={() => setMore(true)}>More ▾</button>}
      </div>
      {cancel && (
        <div className="booking-resched">
          <input name="note" maxLength={300} required minLength={3} placeholder="Client's reason, e.g. no budget yet" autoFocus aria-label="Client's reason for cancelling" />
          <button className="small danger" onClick={pick("CANCELLED")} disabled={pending}>Cancel booking</button>
        </div>
      )}
      {resched && (
        <div className="booking-resched">
          <input type="date" name="new_date" min={today} />
          <input name="note" maxLength={300} placeholder="Note, e.g. w/ DP" />
          <button className="small" onClick={pick("RESCHEDULED")} disabled={pending}>Move</button>
        </div>
      )}
      {s?.error && <span className="small" style={{ color: "var(--bad)" }}>{s.error}</span>}
    </form>
  );
}

/** update-0094: a booking already marked Cancelled without the client's reason. */
export function CancelReasonForm({ id }: { id: string }) {
  const [s, action, pending] = useActionState(setStatus, undefined);
  if (s?.ok) return null;
  return (
    <form action={action} className="booking-resched cancel-reason">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="decision" value="CANCEL_REASON" />
      <span className="small" style={{ color: "var(--bad)", fontWeight: 700 }}>Client reason needed</span>
      <input name="note" maxLength={300} required minLength={3} placeholder="Why did the client cancel?" aria-label="Client's reason for cancelling" />
      <button className="small" disabled={pending}>Save reason</button>
      {s?.error && <span className="small" style={{ color: "var(--bad)" }}>{s.error}</span>}
    </form>
  );
}

export function NoteForm({ id, note }: { id: string; note: string | null }) {
  const [s, action, pending] = useActionState(setStatus, undefined);
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="secondary small" onClick={() => setOpen(true)}>{note ? "Edit note" : "Add note"}</button>;
  return (
    <form action={action} className="booking-resched">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="decision" value="NOTE" />
      <input name="note" maxLength={300} defaultValue={note ?? ""} placeholder="e.g. around 6 PM, call first" autoFocus />
      <button className="small" disabled={pending}>Save</button>
      {s?.error && <span className="small" style={{ color: "var(--bad)" }}>{s.error}</span>}
    </form>
  );
}

/** Builds the same text the team posts in the CSR group chat, for while both are in use. */
export function CopyForGc({ text, label = "Copy for GC" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="secondary small" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); } catch { window.prompt("Copy this:", text); }
    }}>{done ? "Copied" : label}</button>
  );
}

/** update-0081: Sales follow-ups. How they were contacted, then what happened. */
export type FollowUpMatch = { log_id: string; log_no: string | null; service_date: string; branch: string; service: string; amount_cents: number; client_name: string };

/** update-0081 + update-0112 (CHRIS Dec 3): what happened after a follow-up. "Booked after follow-up" asks for the new
 *  visit date; "Already served" asks for the day served and offers to link the Service log entry (optional): entries
 *  whose client name matches are suggested, or an SL no. can be typed. */
export function FollowUpForm({ id, today, matches = [] }: { id: string; today: string; matches?: FollowUpMatch[] }) {
  const [s, action, pending] = useActionState(logFollowUp, undefined);
  const [open, setOpen] = useState<"" | "REBOOKED" | "SERVED">("");
  const [log, setLog] = useState(matches[0]?.log_id ?? "NONE");
  const toggle = (k: "REBOOKED" | "SERVED") => setOpen(open === k ? "" : k);
  const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { timeZone: "UTC", month: "short", day: "numeric" });
  return (
    <form action={action} className="fu-form">
      <input type="hidden" name="id" value={id} />
      <select name="channel" defaultValue="CALL" aria-label="How you contacted them">
        <option value="CALL">Called</option>
        <option value="FACEBOOK">Facebook message</option>
        <option value="SMS">Text</option>
        <option value="OTHER">Other</option>
      </select>
      <input name="note" maxLength={300} placeholder="Note (required if Cancelled: client's reason)" />
      <div className="status-pick">
        <button onClick={pick("STILL_UNRESPONSIVE")} disabled={pending}>Still unresponsive</button>
        <button type="button" className={open === "REBOOKED" ? "on" : ""} onClick={() => toggle("REBOOKED")}>Booked after follow-up…</button>
        <button type="button" className={open === "SERVED" ? "on" : ""} onClick={() => toggle("SERVED")}>Already served…</button>
        <button onClick={pick("CANCELLED")} disabled={pending}>Cancelled</button>
      </div>
      {open === "REBOOKED" && (
        <span className="booking-resched">
          <input type="date" name="new_date" min={today} aria-label="New visit date" />
          <button className="small" onClick={pick("REBOOKED")} disabled={pending}>Save new date</button>
        </span>
      )}
      {open === "SERVED" && (
        <div className="fu-served">
          <label className="small">Day they were served
            <input type="date" name="served_date" max={today} defaultValue={matches[0]?.service_date ?? today} />
          </label>
          <fieldset className="fu-link">
            <legend className="small">Link to their Service log entry <span className="muted">(optional)</span></legend>
            {matches.length > 0 && <p className="small muted fu-hint">Same client name found:</p>}
            {matches.map((m) => (
              <label key={m.log_id} className="fu-opt">
                <input type="radio" name="log" value={m.log_id} checked={log === m.log_id} onChange={() => setLog(m.log_id)} />
                <span><strong>{m.log_no ?? "Entry"}</strong> · {m.client_name} · {m.service} · {m.branch.replace(/ \(.*\)$/, "")} · {day(m.service_date)} · ₱{(m.amount_cents / 100).toLocaleString("en-PH", { maximumFractionDigits: 2 })}</span>
              </label>
            ))}
            <label className="fu-opt">
              <input type="radio" name="log" value="TYPED" checked={log === "TYPED"} onChange={() => setLog("TYPED")} />
              <span>{matches.length ? "Another entry: " : "SL no.: "}
                <input name="sl_no" maxLength={24} placeholder="SL-031226-004" autoComplete="off" className="fu-slno"
                  onFocus={() => setLog("TYPED")} aria-label="SL no. of the entry" />
              </span>
            </label>
            <label className="fu-opt">
              <input type="radio" name="log" value="NONE" checked={log === "NONE"} onChange={() => setLog("NONE")} />
              <span>Don&apos;t link</span>
            </label>
          </fieldset>
          <button className="small" onClick={pick("SERVED")} disabled={pending}>Mark served</button>
        </div>
      )}
      {s?.error && <span className="small" style={{ color: "var(--bad)" }}>{s.error}</span>}
      {s?.ok && <span className="small" style={{ color: "var(--good)" }}>{s.ok}</span>}
    </form>
  );
}
