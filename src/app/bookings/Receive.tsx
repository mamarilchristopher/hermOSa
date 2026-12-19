"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { pick } from "@/lib/decision";
import { linkEntry, setStatus } from "./actions";
import { IconCheckCircle, IconPlus, IconXCircle } from "@/components/Icons";

export function NoShow({ id }: { id: string }) {
  const [s, action, pending] = useActionState(setStatus, undefined);
  return (
    <form action={action} className="rcv-status">
      <input type="hidden" name="id" value={id} />
      <button className="small secondary" onClick={pick("NO_SHOW")} disabled={pending}><IconXCircle />Did not arrive</button>
      {s?.error && <span className="small" style={{ color: "var(--bad)" }}>{s.error}</span>}
    </form>
  );
}

export type LinkChoice = { id: string; label: string; score: number };

/** Arrived, sale not linked: Log the sale (main path), or link an entry already saved for this client. */
export function LogSale({ booking, href, entries = [], linkHref }: { booking: string; href: string; entries?: LinkChoice[]; linkHref?: string }) {
  const [s, action, pending] = useActionState(linkEntry, undefined);
  const best = [...entries].sort((a, b) => b.score - a.score)[0];
  const [open, setOpen] = useState(false);
  if (s?.ok) return <span className="rcv-done with-ic"><IconCheckCircle />{s.ok}</span>;
  return (
    <div className="rcv-log">
      <div className="rcv-log-row">
        <Link className="button small rcv-log-btn" href={href}><IconPlus />Log the sale</Link>
        {entries.length > 0 && !open && <button type="button" className="secondary small" onClick={() => setOpen(true)}>Already logged? Link it</button>}
        {entries.length === 0 && linkHref && <Link className="small" href={linkHref}>Already logged? Link it</Link>}
      </div>
      {open && (
        <form action={action} className="rcv-link">
          <input type="hidden" name="booking" value={booking} />
          <select name="log" defaultValue={best && best.score > 0 ? best.id : ""} aria-label="Service log entry for this client">
            <option value="" disabled>Pick the entry…</option>
            {entries.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
          </select>
          <button className="small" disabled={pending}>Link</button>
          <button type="button" className="secondary small" onClick={() => setOpen(false)}>Cancel</button>
          {s?.error && <span className="small" style={{ color: "var(--bad)" }}>{s.error}</span>}
        </form>
      )}
    </div>
  );
}
