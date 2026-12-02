"use client";
import { useState } from "react";
import { setDone, useDone } from "./doneStore";

/** Delegating a fix (CHRIS Nov 28): copy the link, the values and the numbered steps to send to whoever does it,
 *  and tick Done on this device once it's finished. A ticked card folds to the bottom of the list (v0.107.3). */
export function TaskChip({ id, text }: { id: string; text: string }) {
  const done = !!useDone([id])?.has(id);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { setCopied(false); }
  };
  return (
    <>
      <button type="button" className="adv-ok adv-copy" onClick={copy} title="Copies the link, the settings and the numbered steps, ready to send">{copied ? "✓ Copied" : "Copy steps"}</button>
      <button type="button" className={`adv-ok adv-done${done ? " on" : ""}`} onClick={() => setDone(id, !done)} aria-pressed={done}>{done ? "✓ Done" : "Done"}</button>
    </>
  );
}
