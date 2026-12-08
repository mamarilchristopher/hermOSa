"use client";
import { useActionState, useEffect, useState } from "react";
import { STAGE_CHOICES, isClosed, needsRefund } from "@/lib/backjobs";
import { untagCase, updateCase } from "./actions";

/**
 * Move a backjob case along (update-0125, CHRIS Dec 9): pick the stage; "Returned to clinic" logs a numbered return visit
 * on the day picked; closing asks what was done, and Refund with quitclaim asks for the amount. A tag made from a sale by
 * mistake can be removed while the client hasn't come back.
 */
export function CaseUpdate({ id, status, refund, today, removable }: { id: string; status: string; refund: number | null; today: string; removable: boolean }) {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState(status);
  const [state, action, pending] = useActionState(updateCase, undefined);
  const [untag, untagAction, untagging] = useActionState(untagCase, undefined);
  const closed = isClosed(status);
  useEffect(() => { if (state?.ok) setOpen(false); }, [state]);
  if (!open) {
    return (
      <div className="bj-case-actions">
        <button type="button" className="secondary small" onClick={() => { setPick(closed ? status : "RETURNED"); setOpen(true); }}>{closed ? "Reopen or edit" : "Update stage"}</button>
        {!closed && <button type="button" className="link-button small" onClick={() => { setPick("RETURNED"); setOpen(true); }}>Log a return visit</button>}
        {removable && (
          <form action={untagAction} onSubmit={(e) => { if (!confirm("Remove this backjob tag? Use this only if it was tagged by mistake.")) e.preventDefault(); }}>
            <input type="hidden" name="id" value={id} />
            <button type="submit" className="link-button small remove" disabled={untagging}>{untagging ? "Removing…" : "Remove tag"}</button>
          </form>
        )}
        {state?.ok && <span className="small">{state.ok}</span>}
        {untag?.error && <span className="small" style={{ color: "var(--bad)" }}>{untag.error}</span>}
      </div>
    );
  }
  const closing = isClosed(pick);
  const returned = pick === "RETURNED";
  return (
    <form action={action} className="bj-case-form" key={state?.n ?? 0}>
      <input type="hidden" name="id" value={id} />
      <label>
        <span>Stage</span>
        <select name="status" value={pick} onChange={(e) => setPick(e.target.value)}>
          {STAGE_CHOICES.map((s) => <option key={s.v} value={s.v}>{s.closed ? `Close: ${s.label}` : s.v === "RETURNED" ? "Returned to clinic (log a visit)" : s.label}</option>)}
        </select>
      </label>
      {returned && (
        <label>
          <span>Day the client came back</span>
          <input type="date" name="date" required defaultValue={today} max={today} />
        </label>
      )}
      {needsRefund(pick) && (
        <label>
          <span>Refund amount (₱)</span>
          <input name="refund" inputMode="decimal" required defaultValue={refund ? String(refund / 100) : ""} placeholder="e.g. 2,500" />
        </label>
      )}
      <label className="wide">
        <span>{closing ? "What was done (needed to close)" : "Note (optional)"}</span>
        <textarea name="resolution" rows={2} maxLength={500} required={closing}
          placeholder={pick === "REFUND_QUITCLAIM" ? "e.g. Client agreed to a half refund by GCash and signed the quitclaim"
            : pick === "RESOLVED" ? "e.g. Touch-up done, client happy with the result"
            : pick === "REFERRED_DOCTOR" ? "e.g. Dr. to check on Saturday"
            : pick === "ASKED_TO_VISIT" ? "e.g. Messaged on FB, coming Saturday"
            : returned ? "e.g. Checked the threads, touch-up done" : "e.g. Client not replying since Dec 9"} />
      </label>
      <div className="bj-case-buttons">
        <button type="submit" className="small" disabled={pending}>{pending ? "Saving…" : closing ? "Close case" : returned ? "Log visit" : "Save"}</button>
        <button type="button" className="secondary small" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      {state?.error && <div className="notice error small">{state.error}</div>}
    </form>
  );
}
