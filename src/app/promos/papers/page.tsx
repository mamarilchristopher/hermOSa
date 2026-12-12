import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { EB_Garamond, Montserrat } from "next/font/google";
import { requireAccess } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { CardSheets, ChecklistSheets, ScheduleSheets, type PaperModel } from "@/components/GlowPapers";
import { glowKeyOf, glowPlanByKey, glowRows, isGlowParts } from "@/lib/glowUp";
import type { PlanStep } from "@/lib/promoRules";
import type { PromoPart } from "@/lib/promoTrack";
import { PrintButton } from "./PrintButton";
import "./papers.css";

const serif = EB_Garamond({ subsets: ["latin"], weight: ["500", "600"], style: ["normal", "italic"], variable: "--gy-serif", display: "swap" });
const sans = Montserrat({ subsets: ["latin"], weight: ["500", "600", "700", "800"], variable: "--gy-sans", display: "swap" });

const DOCS = [
  { key: "guide", label: "Client schedule", page: "A4" },
  { key: "clinic", label: "Clinic copy", page: "A4" },
  { key: "cards", label: "Session card", page: "A5" },
  { key: "checklist", label: "Safety checklist", page: "A4" },
] as const;
type Doc = (typeof DOCS)[number]["key"];

type Card = {
  ok: boolean; error?: string;
  client: { id: string; name: string; contact: string | null; branch: string; start_on: string; ends_on: string; schedule: PlanStep[]; state: string };
  promo: { id: string; title: string; parts: PromoPart[] };
  logs: { service_id: string; date: string; n: number }[];
};

/**
 * Glow Up Year papers (CHRIS Dec 12, v1.18.0). ?client=<promo client id>: that client's schedule (client copy and clinic
 * copy), session card and safety checklist, filled in. ?plan=<key>: the blank templates of a plan, to print and fill
 * in by hand (&name= puts the client's name on the safety checklist before payment).
 */
export default async function GlowPapers({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const doc: Doc = (DOCS.find((d) => d.key === sp.doc)?.key ?? "guide") as Doc;
  const { supabase, access } = await requireAccess();
  preloadTopBar(access);

  let m: PaperModel | null = null;
  let back = { href: "/promos/glow-up", label: "Glow Up Year templates" };
  let file = "Glow-Up-Year";
  const clientId = z.uuid().safeParse(sp.client).success ? sp.client! : null;
  if (clientId) {
    const { data } = await supabase.rpc("promo_client_card", { p_id: clientId });
    const c = data as Card | null;
    if (!c?.ok || !isGlowParts(c.promo.parts)) {
      return (<><TopBar access={access} /><main><h1>Glow Up Year papers</h1><div className="notice info">{c?.ok ? "This client's promo is not a Glow Up Year plan." : "That client's plan wasn't found, or you can't open it."}</div></main></>);
    }
    const plan = glowPlanByKey(glowKeyOf(c.promo.parts));
    const done: Record<string, string[]> = {};
    for (const l of [...c.logs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.n - b.n))) (done[l.service_id] ??= []).push(l.date);
    m = {
      letter: plan?.letter ?? "", track: plan?.track ?? c.promo.title.replace(/^Glow Up Year:\s*/i, ""), tier: plan?.tier ?? "",
      price: plan?.price ?? 0, parts: c.promo.parts, done,
      rows: glowRows(c.promo.parts, c.client.start_on, c.client.schedule, done),
      client: { name: c.client.name, contact: c.client.contact, branch: c.client.branch, start: c.client.start_on, ends: c.client.ends_on },
    };
    back = { href: `/promos/client/${clientId}`, label: c.client.name };
    file = `Glow-Up-Year-${c.client.name.replace(/[^A-Za-z0-9]+/g, "-")}`;
  } else {
    const plan = glowPlanByKey(sp.plan);
    if (!plan && doc !== "checklist") redirect("/promos/glow-up");
    if (plan) {
      m = { letter: plan.letter, track: plan.track, tier: plan.tier, price: plan.price, parts: plan.parts, rows: glowRows(plan.parts, null), client: null };
      file = `Glow-Up-Year-${plan.letter}-${plan.tier}`;
    }
  }
  const name = !clientId && sp.name ? sp.name.slice(0, 120) : null;
  const href = (d: Doc) => `/promos/papers?${new URLSearchParams({ ...(clientId ? { client: clientId } : sp.plan ? { plan: sp.plan } : {}), ...(name ? { name } : {}), doc: d }).toString()}`;
  const page = DOCS.find((d) => d.key === doc)!.page;
  return (
    <>
      <TopBar access={access} />
      <main className={`${serif.variable} ${sans.variable}`}>
        <div className="no-print">
          <p className="small"><Link href={back.href}>← {back.label}</Link></p>
          <h1>Glow Up Year papers{m ? `: ${m.track} ${m.tier}` : ""}</h1>
          <p className="small muted">{m?.client ? `Filled in for ${m.client.name}. Sessions logged in the Service log show as done.` : "Blank templates to print and fill in by hand."} {page === "A5" ? "Print on A5 (or A4, fit to page), front and back." : "Print on A4."}</p>
          <div className="gy-tools">
            <div className="segmented" role="tablist" aria-label="Paper">
              {DOCS.filter((d) => m || d.key === "checklist").map((d) => <Link key={d.key} href={href(d.key)} className={d.key === doc ? "on" : ""} role="tab" aria-selected={d.key === doc}>{d.label}</Link>)}
            </div>
            <PrintButton file={`${file}-${doc}`} />
          </div>
        </div>
        <style>{page === "A5" ? "@media print{@page{size:210mm 148mm;margin:0}}" : "@media print{@page{size:A4;margin:0}}"}</style>
        <div className="gy-stage">
          {doc === "guide" && m && <ScheduleSheets m={m} kind="guide" />}
          {doc === "clinic" && m && <ScheduleSheets m={m} kind="clinic" />}
          {doc === "cards" && m && <CardSheets m={m} />}
          {doc === "checklist" && <ChecklistSheets m={m} name={name} all={!m} />}
        </div>
      </main>
    </>
  );
}
