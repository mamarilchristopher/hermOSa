"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { BACKJOB_REASONS } from "@/lib/backjobs";
import { IconWrench } from "@/components/Icons";
import { tagSale } from "../clinic/backjobs/actions";

export type TagLine = { id: string; service: string; doneBy: string | null };

/**
 * Tag a sale as a backjob (update-0125, CHRIS Dec 9). Owners and the GM pick what needs fixing and write a short reason
 * (both required). The sale's Done by (the Lead or Solo) is notified, and the case starts on the Backjob log.
 * A visit with several services asks which one. Commission is not touched.
 */
export function TagBackjob({ client, lines }: { client: string; lines: TagLine[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [shown, setShown] = useState(false);
  const [line, setLine] = useState(lines[0]?.id ?? "");
  const [state, action, pending] = useActionState(tagSale, undefined);
  useEffect(() => { if (shown && ref.current && !ref.current.open) ref.current.showModal(); }, [shown]);
  useEffect(() => { if (state?.ok) ref.current?.close(); }, [state]);
  const pick = lines.find((l) => l.id === line) ?? lines[0];
  if (!pick) return null;
  return (
    <>
      <button type="button" className="secondary small" onClick={() => setShown(true)}><IconWrench className="ic-lead" />Tag as backjob</button>
      {state?.ok && <span className="small bj-tag-ok">{state.ok}</span>}
      <dialog ref={ref} className="sheet bj-tag-sheet" onClose={() => setShown(false)}>
        {shown && (
          <form action={action} className="bj-tag-form" key={state?.n ?? 0}>
            <div className="record-head"><span className="small muted">Tag as backjob</span><strong>{client}</strong></div>
            {lines.length > 1 ? (
              <label>
                <span>Which service needs fixing?</span>
                <select name="log" value={pick.id} onChange={(e) => setLine(e.target.value)}>
                  {lines.map((l) => <option key={l.id} value={l.id}>{l.service}{l.doneBy ? ` (${l.doneBy})` : ""}</option>)}
                </select>
              </label>
            ) : (
              <>
                <input type="hidden" name="log" value={pick.id} />
                <div className="small"><span className="muted">Service</span> <b>{pick.service}</b></div>
              </>
            )}
            <label>
              <span>What needs fixing?</span>
              <select name="reason" required defaultValue="">
                <option value="" disabled>Pick one</option>
                {BACKJOB_REASONS.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}
              </select>
            </label>
            <label>
              <span>Short reason</span>
              <textarea name="note" rows={2} required minLength={3} maxLength={200} placeholder="e.g. Left side lower, client messaged on FB Dec 9" />
            </label>
            <p className="small muted bj-tag-who">
              {pick.doneBy ? <><b>{pick.doneBy}</b> (Done by) will be notified.</> : "No Done by on this sale, so nobody is notified."} The case goes to the Backjob log. Commission doesn&apos;t change.
            </p>
            <div className="row-buttons">
              <button type="submit" disabled={pending}>{pending ? "Tagging…" : "Tag as backjob"}</button>
              <button type="button" className="secondary" onClick={() => ref.current?.close()}>Cancel</button>
            </div>
            {state?.error && <div className="notice error small">{state.error}</div>}
          </form>
        )}
      </dialog>
    </>
  );
}
