"use client";

import { useActionState, useRef, useState, type ReactNode } from "react";
import { pick } from "@/lib/decision";
import { setStatus } from "./actions";
import "./visit.css";

const paths = {
  book: "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 15l3 3 5-5",
  road: "M3 13l3-7h12l3 7v5H3zM3 13h18M5 18v2m14-2v2M6 15.5h1m10 0h1",
  visit: "M3 20h18M6 20V4h12v16M9 20v-5h6v5M10 9h4m-2-2v4",
  peso: "M8 21V4h5a5 5 0 0 1 0 10H8M4 7.5h17m-17 3h17",
  done: "M5 12.5l4.5 4.4L19.5 7",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2",
};
type Icon = keyof typeof paths;
function Glyph({ icon }: { icon: Icon }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[icon]} /></svg>;
}

type Props = {
  id: string; client: string; status: string; label: string; canMark: boolean; sold: boolean;
  bookingDate: string; bookedBy?: string; update?: { actor: string; day: string; time: string };
  title: ReactNode; service: ReactNode; children?: ReactNode;
};
type Step = { icon: Icon; label: string; kind: "past" | "current" | "next" | "later" | "success"; decision?: "ARRIVED" | "ARRIVING" };

export function VisitTimeline({ id, client, status, label, canMark, sold, bookingDate, bookedBy, update, title, service, children }: Props) {
  const [result, action, pending] = useActionState(setStatus, undefined);
  const [selected, select] = useState<Step>();
  const dialog = useRef<HTMLDialogElement>(null);
  const booked = status === "BOOKED" || status === "CONFIRMED";
  const arriving = status === "ARRIVING";
  const arrived = status === "ARRIVED";
  const active = booked || arriving || arrived || status === "DONE";
  const saleReady = !sold && !!children;
  // Only show known states. Direct arrivals can skip Arriving, and a sale can be logged on the way.
  const steps: Step[] = [{ icon: "book", label: status === "CONFIRMED" ? "Confirmed" : "Booked", kind: booked ? "current" : "past" }];
  if (booked || arriving) steps.push({ icon: "road", label: "Arriving", kind: arriving ? "current" : canMark ? "next" : "later", decision: booked && canMark ? "ARRIVING" : undefined });
  if (booked || arriving || arrived) steps.push({ icon: "visit", label: "Arrived", kind: arrived ? "current" : canMark ? "next" : "later", decision: !arrived && canMark ? "ARRIVED" : undefined });
  steps.push({ icon: sold ? "done" : "peso", label: sold ? "Sale logged" : saleReady ? "Log sale" : "Sale", kind: sold ? "success" : saleReady ? "next" : "later" });
  const current = steps.find(s => s.kind === "current") ?? steps.find(s => s.kind === "success") ?? { icon: "clock" as const, label, kind: "current" as const };
  const show = (step: Step) => { select(step); dialog.current?.showModal(); };
  const initial = selected?.label === "Booked" && selected.icon === "book";
  const sale = selected?.icon === "peso" && saleReady;
  return <>
    <div className="visit-heading">{title}
      {update && <button type="button" className="visit-update" onClick={() => show(current)} aria-label={"Latest update for " + client + " by " + update.actor + " at " + update.time}>
        <Glyph icon="clock" /><span><span className="visit-long">Updated by </span><b>{update.actor}</b> · {update.time}</span>
      </button>}
    </div>
    {service}
    {!active ? <strong className="visit-exception">{label}</strong> : <>
      <form action={action} className="visit-progress">
        <input type="hidden" name="id" value={id} />
        <ol aria-label={"Visit progress for " + client}>
          {steps.map(step => <li key={step.icon} className={step.kind} aria-current={step === current ? "step" : undefined}>
            <button type={step.decision ? "submit" : "button"} disabled={pending} onClick={step.decision ? pick(step.decision) : () => show(step)}
              aria-label={(step.decision ? "Mark " : "") + step.label + " for " + client}>
              <span className="visit-icon"><Glyph icon={step.icon} /></span>
              <span>{step.label}{step.kind === "next" && <span aria-hidden="true"> →</span>}</span>
            </button>
          </li>)}
        </ol>
        {result?.error && <span role="alert" className="small" style={{color:"var(--bad)"}}>{result.error}</span>}
      </form>
      {status === "DONE" && !sold && <strong className="small">Done · No linked sale</strong>}
    </>}
    <dialog ref={dialog} className="visit-dialog" aria-label={(selected?.label ?? label) + " · " + client}
      onCancel={() => select(undefined)} onClose={() => select(undefined)}
      onClick={e => { if (e.target === e.currentTarget) { const r = e.currentTarget.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.current?.close(); } }}>
      <button type="button" className="visit-close" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
      {selected && <>
        <div className="visit-caption"><span className="visit-icon"><Glyph icon={selected.icon} /></span><div><h2>{selected.label}</h2>{client}</div></div>
        {sale ? children : selected.kind === "later" ? <p>{selected.icon === "peso" && booked ? "Available when the client is arriving or has arrived." : "This action is unavailable for this visit."}</p>
          : initial ? <dl><div><dt>Booked by</dt><dd>{bookedBy || "Unrecorded"}</dd></div><div><dt>Booking date</dt><dd>{bookingDate}</dd></div></dl>
          : update ? <dl><div><dt>Updated by</dt><dd>{update.actor}</dd></div><div><dt>{update.day}</dt><dd>{update.time} <small>Manila</small></dd></div></dl>
          : <p>No update details recorded.</p>}
        {selected.kind === "success" && <p>Service linked. Payment and approval are separate.</p>}
      </>}
    </dialog>
  </>;
}
