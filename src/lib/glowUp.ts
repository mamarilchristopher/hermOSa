/**
 * Glow Up Year (CHRIS Dec 12 2026, v1.18.0): year plans sold in full, tracked like a promo program (update-0087), with a
 * fixed, safety-checked week-by-week schedule. Picking a Glow Up Year item in the Service log starts the client's plan;
 * the app then makes their schedule (client copy + clinic copy), safety checklist and session cards, ready to print or
 * copy, plus blank templates to print and fill in by hand.
 *
 * A Glow Up Year promo's parts carry `glow` (the plan key, e.g. "A-59990"), `code` and `weeks` (week 1 = first visit).
 * Everything here works from those parts, so the plans can change without code changes.
 */
import { addD, type PlanStep } from "./promoRules";
import { GLOW_PLANS, type GlowPlan } from "./glowUpPlans";

export type GlowPartLike = { service_id?: string; code?: string; name: string; sessions: number; weeks?: number[]; glow?: string };

export const isGlowParts = (parts: GlowPartLike[] | null | undefined) => !!parts?.length && parts.some((p) => Array.isArray(p.weeks));
export const glowKeyOf = (parts: GlowPartLike[] | null | undefined) => parts?.find((p) => p.glow)?.glow ?? null;
export const glowPlanByKey = (key: string | null | undefined): GlowPlan | null => GLOW_PLANS.find((p) => p.key === key) ?? null;
export const glowTitle = (p: Pick<GlowPlan, "track" | "tier">) => `Glow Up Year: ${p.track} ${p.tier}`;
export const pesoWhole = (cents: number) => `₱${Math.round(cents / 100).toLocaleString("en-PH")}`;

/** Week → date (week 1 = the first visit). */
export const weekDate = (start: string, week: number) => addD(start, 7 * (week - 1));
/** Week → month of the plan (1–12), like the A4 posters. */
export function weekMonth(week: number) {
  let m = 1;
  for (let k = 1; k <= 12; k++) if (1 + Math.round(((k - 1) * 52) / 12) <= week) m = k;
  return m;
}

/** The client's plan from their first visit: every part's sessions on their weeks. Parts without weeks (e.g. the
 *  birthday facial) are not dated; they are logged when the client comes. */
export function glowSchedule(parts: GlowPartLike[], start: string): PlanStep[] {
  const out: PlanStep[] = [];
  for (const p of parts) {
    if (!p.service_id || !Array.isArray(p.weeks)) continue;
    [...p.weeks].sort((a, b) => a - b).slice(0, p.sessions).forEach((w, i) => out.push({ d: weekDate(start, w), s: p.service_id!, n: i + 1 }));
  }
  return out.sort((a, b) => (a.d === b.d ? 0 : a.d < b.d ? -1 : 1));
}

/** The rest of the plan from a new day: sessions not done keep their spacing (the safe gaps of the checked plan) and
 *  move together so the first one lands on `from`. Anything that would go past the end date is dropped. */
export function glowReplan(plan: (PlanStep & { doneOn?: string | null })[], from: string, end: string): PlanStep[] {
  const rest = plan.filter((s) => !s.doneOn).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  if (!rest.length) return [];
  const shift = Math.round((Date.parse(`${from}T00:00:00Z`) - Date.parse(`${rest[0].d}T00:00:00Z`)) / 86400000);
  return rest.map((s) => ({ s: s.s, n: s.n, d: addD(s.d, shift) })).filter((s) => s.d <= end);
}

/** Sessions with no date: parts without weeks (the birthday facial), and sessions a plan promises beyond its schedule
 *  (CHRIS Dec 12: free Signature Facials that don't fit are any time, shareable with family and friends). */
export function anyTime(parts: GlowPartLike[]): string[] {
  const out: string[] = [];
  for (const p of parts) {
    const dated = Array.isArray(p.weeks) ? Math.min(p.weeks.length, p.sessions) : 0;
    const extra = p.sessions - dated;
    if (extra <= 0) continue;
    const free = /signature facial/i.test(p.name);
    const label = dated === 0 && extra === 1 ? p.name : `${extra} ${dated ? "more " : ""}× ${p.name}`;
    out.push(free ? `${label} (you can share ${extra === 1 ? "it" : "these"} with family and friends)` : label);
  }
  return out;
}

/** Client-facing label of one session ("Barbie Arms round 2, dose 1 of 3"). */
export function sessionLabel(p: GlowPartLike, n: number) {
  const dose = /^Barbie Arms (1st|2nd|3rd) dose$/i.exec(p.name);
  if (dose) return `Barbie Arms round ${n}, dose ${dose[1][0]} of 3`;
  return p.sessions > 1 ? `${p.name} ${n} of ${p.sessions}` : p.name;
}

export type GlowRow = { no: number; week: number; month: number; items: string[]; date: string | null; doneOn: string | null };
/** One row per visit, in order: the plan's weeks, dated from `start` when known. `done` = sessions done per part
 *  (service id → dates done, in order), to tick the clinic copy. */
export function glowRows(parts: GlowPartLike[], start: string | null, plan?: PlanStep[] | null, done?: Record<string, string[]>): GlowRow[] {
  // Dates come from the client's saved plan when there is one (it may have been moved), else from the weeks.
  const byKey = new Map<string, string>();
  for (const st of plan ?? []) byKey.set(`${st.s}#${st.n}`, st.d);
  const visits = new Map<string, { week: number; date: string | null; items: string[]; dones: (string | null)[] }>();
  for (const p of parts) {
    if (!Array.isArray(p.weeks)) continue;
    [...p.weeks].sort((a, b) => a - b).slice(0, p.sessions).forEach((w, i) => {
      const n = i + 1;
      const saved = p.service_id ? byKey.get(`${p.service_id}#${n}`) : undefined;
      const date = saved ?? (start ? weekDate(start, w) : null);
      const week = saved && start ? Math.round((Date.parse(`${saved}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / (7 * 86400000)) + 1 : w;
      const k = date ?? `w${String(w).padStart(2, "0")}`;
      const v = visits.get(k) ?? { week, date, items: [], dones: [] };
      v.items.push(sessionLabel(p, n));
      v.dones.push(p.service_id ? done?.[p.service_id]?.[i] ?? null : null);
      visits.set(k, v);
    });
  }
  return [...visits.values()]
    .sort((a, b) => (a.date && b.date ? (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) : a.week - b.week))
    .map((v, i) => ({ no: i + 1, week: v.week, month: weekMonth(Math.max(1, v.week)), items: v.items, date: v.date,
      doneOn: v.dones.every((d) => d) ? (v.dones.filter(Boolean).sort().at(-1) as string) : null }));
}

/** What the plan includes, one line per service ("2 Barbie Arms rounds (3 doses each)", "12 Glass Skin Hydrafacials"). */
export function inclusions(parts: GlowPartLike[]): string[] {
  const out: string[] = [];
  const bar = parts.find((p) => /^Barbie Arms 1st dose$/i.test(p.name));
  for (const p of parts) {
    if (/^Barbie Arms (2nd|3rd) dose$/i.test(p.name)) continue;
    if (p === bar) { out.push(`${p.sessions} Barbie Arms round${p.sessions === 1 ? "" : "s"} (3 doses each)`); continue; }
    out.push(p.sessions === 1 ? p.name : `${p.sessions} × ${p.name}`);
  }
  return out;
}

/** Session-card groups: one box per session, Barbie doses together as rounds. */
export function cardGroups(parts: GlowPartLike[]): { title: string; boxes: string[]; serviceIds: string[] }[] {
  const groups: { title: string; boxes: string[]; serviceIds: string[] }[] = [];
  const doses = parts.filter((p) => /^Barbie Arms (1st|2nd|3rd) dose$/i.test(p.name));
  if (doses.length) {
    const rounds = Math.max(...doses.map((d) => d.sessions));
    const boxes: string[] = [];
    for (let r = 1; r <= rounds; r++) for (let d = 1; d <= 3; d++) boxes.push(`R${r}·D${d}`);
    groups.push({ title: `Barbie Arms · ${rounds} round${rounds === 1 ? "" : "s"} of 3 doses`, boxes, serviceIds: doses.map((d) => d.service_id ?? "") });
  }
  for (const p of parts) {
    if (doses.includes(p)) continue;
    groups.push({ title: `${p.name} · ${p.sessions} session${p.sessions === 1 ? "" : "s"}`, boxes: Array.from({ length: p.sessions }, (_, i) => String(i + 1)), serviceIds: [p.service_id ?? ""] });
  }
  return groups;
}

/** Copy-paste text for the client (Messenger): the plan, what it includes, every visit with its date, and the rules. */
export function glowText(p: { title: string; client: string; start: string; ends: string; parts: GlowPartLike[]; plan?: PlanStep[] | null }) {
  const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const rows = glowRows(p.parts, p.start, p.plan);
  const undated = anyTime(p.parts);
  return [
    `${p.title}`, `Client: ${p.client}`, `First session: ${day(p.start)} · use all sessions by ${day(p.ends)}`, "",
    "YOUR PLAN INCLUDES", ...inclusions(p.parts).map((x) => `• ${x}`), "",
    "YOUR SCHEDULE", ...rows.map((r) => `${r.no}. ${r.date ? day(r.date) : `Week ${r.week}`}: ${r.items.join(" + ")}`),
    ...(undated.length ? ["", `Any time in the year (just tell us): ${undated.join("; ")}.`] : []), "",
    "Message us a day before each visit to confirm your slot. A visit can move a few days; we keep the safe spacing between treatments.",
    "Paid in full; non-refundable. Valid 12 months from your first session.",
    "QC Main · Fairview · Sta. Maria, Bulacan · Marikina",
  ].join("\n");
}
