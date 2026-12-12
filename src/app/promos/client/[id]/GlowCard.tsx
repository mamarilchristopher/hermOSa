"use client";
import Link from "next/link";
import { useState } from "react";
import { glowText, type GlowPartLike } from "@/lib/glowUp";
import type { PlanStep } from "@/lib/promoRules";

/** Glow Up Year (v1.18.0): this client's papers to print, and the plan as text to paste in their chat. */
export function GlowCard(p: { id: string; title: string; client: string; start: string; ends: string; parts: GlowPartLike[]; plan: PlanStep[] }) {
  const [note, setNote] = useState<{ ok?: string; error?: string } | null>(null);
  const href = (doc: string) => `/promos/papers?client=${p.id}&doc=${doc}`;
  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Glow Up Year papers</h2>
      <p className="small muted">Filled in for {p.client}, ready to print (or save as PDF). The clinic copy and session card show the sessions already logged.</p>
      <div className="gy-papers">
        <Link className="button secondary small" href={href("guide")}>Client schedule</Link>
        <Link className="button secondary small" href={href("clinic")}>Clinic copy</Link>
        <Link className="button secondary small" href={href("cards")}>Session card</Link>
        <Link className="button secondary small" href={href("checklist")}>Safety checklist</Link>
        <button type="button" className="secondary small" onClick={async () => {
          try { await navigator.clipboard.writeText(glowText({ title: p.title, client: p.client, start: p.start, ends: p.ends, parts: p.parts, plan: p.plan })); setNote({ ok: "Plan and schedule copied. Paste it in the client's chat." }); }
          catch { setNote({ error: "Could not copy. Try again." }); }
        }}>Copy plan + schedule text</button>
      </div>
      {note?.ok && <div className="notice ok small">{note.ok}</div>}
      {note?.error && <div className="notice error small">{note.error}</div>}
    </div>
  );
}
