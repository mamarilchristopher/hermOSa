"use client";
import type { ReactNode } from "react";
import { IconCheckCircle, IconWarning } from "@/components/Icons";
import { setDone, useDone } from "./doneStore";

/**
 * One move card (v0.107.3, CHRIS Dec 2 "I just want the latest compilations of actionable items").
 * Ticked Done → folds to a one-line row at the bottom of the list, with Undo.
 * When the page checked Meta live and this card is still here, Meta still has the old setting: a ticked card stays open
 * and says so instead of folding (only for cards Meta can confirm: settings, budgets, pausing).
 */
export function MoveCard({ id, tone, title, tag, checkable, liveOk, children }: {
  id: string; tone: string; title: string; tag: string; checkable: boolean; liveOk: boolean; children: ReactNode;
}) {
  const done = !!useDone([id])?.has(id);
  const stillOld = done && checkable && liveOk;
  if (done && !stillOld) {
    return (
      <article className="adv-move adv-folded">
        <IconCheckCircle size={18} className="adv-folded-ic" />
        <span className="adv-folded-t"><b>Done</b> · {title}<small>{tag}</small></span>
        <button type="button" className="adv-undo" onClick={() => setDone(id, false)}>Undo</button>
      </article>
    );
  }
  return (
    <article className={`adv-move ${tone}${stillOld ? " adv-still" : ""}`}>
      {stillOld && <div className="adv-still-note"><IconWarning size={16} /> You ticked Done, but Meta still shows the old setting. Check it once more.</div>}
      {children}
    </article>
  );
}

/** "n to do" in the card heading, leaving out ticked cards (the server count shows until the ticks are read). */
export function MovesLeft({ ids, keep = [] }: { ids: string[]; keep?: string[] }) {
  const done = useDone(ids);
  // keep: cards Meta was asked about live and still disagrees with, so a tick doesn't count them as done.
  const left = done ? ids.filter((x) => !done.has(x) || keep.includes(x)).length : ids.length;
  const ticked = ids.length - left;
  return <>{left ? `${left} to do` : "all done"}{ticked ? ` · ${ticked} done` : ""}</>;
}
