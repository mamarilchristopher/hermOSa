import Link from "next/link";
import { requireAccess } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { GLOW_PLANS } from "@/lib/glowUpPlans";
import { glowKeyOf, glowPlanByKey, inclusions, isGlowParts, pesoWhole } from "@/lib/glowUp";
import type { PromoOptions } from "@/lib/promoTrack";

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Glow Up Year (CHRIS Dec 12, v1.18.0): the plans, blank papers to print, and the clients on a plan. */
export default async function GlowUpYear() {
  const { supabase, access } = await requireAccess();
  preloadTopBar(access);
  const { data } = await supabase.rpc("promo_log_options");
  const o = (data as (PromoOptions & { ok: boolean }) | null)?.ok ? (data as PromoOptions) : null;
  const glowPromos = (o?.promos ?? []).filter((p) => isGlowParts(p.parts));
  const clients = (o?.clients ?? []).filter((c) => glowPromos.some((p) => p.id === c.promo_id))
    .map((c) => ({ ...c, plan: glowPlanByKey(glowKeyOf(glowPromos.find((p) => p.id === c.promo_id)?.parts)) }));
  const tiers = [...new Set(GLOW_PLANS.map((p) => p.price))].sort((a, b) => a - b);
  return (
    <>
      <TopBar access={access} />
      <main className="promos">
        <p className="small"><Link href="/services">← Service log</Link></p>
        <h1>Glow Up Year</h1>
        <p className="muted small">
          Year plans, paid in full. To sell one, log the plan&apos;s payment in the Service log and pick &quot;New client&quot;: the app makes the
          client&apos;s schedule, clinic copy, session card and safety checklist. Print the blank papers below to fill in by hand.
        </p>
        {glowPromos.length === 0 && <div className="notice info">The Glow Up Year plans are not in the Service log yet (the owner runs update-0130 first). The blank papers below already work.</div>}

        <div className="card">
          <h2 style={{ marginTop: 0 }}>Clients on a plan ({clients.length})</h2>
          {clients.length === 0 ? <p className="small muted">No one yet.</p> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Client</th><th>Plan</th><th>Started</th><th>Use by</th><th>Paid</th></tr></thead>
              <tbody>{clients.map((c) => (
                <tr key={c.id}>
                  <td><Link href={`/promos/client/${c.id}`}>{c.client}</Link></td>
                  <td>{c.plan ? `${c.plan.letter} · ${c.plan.track} ${c.plan.tier}` : "Glow Up Year"}</td>
                  <td className="nowrap">{day(c.start_on)}</td><td className="nowrap">{day(c.ends_on)}</td>
                  <td className="nowrap">{c.paid_cents >= c.price_cents ? "In full" : `${pesoWhole(c.paid_cents)} of ${pesoWhole(c.price_cents)}`}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </div>

        <div className="card">
          <h2 style={{ marginTop: 0 }}>Blank papers to print</h2>
          <p className="small"><Link href="/promos/papers?doc=checklist">Safety checklist before purchase (all treatments)</Link></p>
          {tiers.map((price) => (
            <div key={price}>
              <h3>{GLOW_PLANS.find((p) => p.price === price)?.tier} {pesoWhole(price)}</h3>
              <div className="gy-plans">
                {GLOW_PLANS.filter((p) => p.price === price).map((p) => (
                  <div key={p.key} className="gy-plan">
                    <b>Plan {p.letter} · {p.track}</b>
                    <span className="small muted">{inclusions(p.parts).join(" · ")}</span>
                    <span className="small">
                      {(["guide", "clinic", "cards", "checklist"] as const).map((d, i) => (
                        <span key={d}>{i > 0 ? " · " : ""}<Link href={`/promos/papers?plan=${p.key}&doc=${d}`}>{{ guide: "Client schedule", clinic: "Clinic copy", cards: "Session card", checklist: "Safety checklist" }[d]}</Link></span>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </main>
    </>
  );
}
