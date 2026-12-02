import { redirect } from "next/navigation";
import { requireAccess, can } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { manilaToday } from "@/lib/dates";
import { photoUrls } from "@/lib/photos";
import { startNow } from "@/lib/startNow";
import type { AdsAuto, Category, PayrollAuto, Scope } from "@/lib/expenses";
import { addDays, autoRows, buildLog, type By, type LightExpense, type LogExpense } from "@/lib/expenseLog";
import { every } from "@/app/business/load";
import { AllEntriesView } from "./View";
import type { CatOpt } from "../Forms";

/** Business › Expenses › All entries (CHRIS Dec 2, option A): every expense up to now, day by day, with the running total.
 *  Owners, the GM and Finance can add; Auditors read only. No new database update needed. */
export default async function AllExpensesPage({ searchParams }: { searchParams: Promise<{ branch?: string; by?: string; days?: string; ok?: string; err?: string }> }) {
  const { supabase, access, branches } = await requireAccess();
  const management = access.grants.some((g) => g.branch_id === null && (g.role === "OWNER" || g.role === "MANAGER"));
  const finance = can(access, ["FINANCE"], null), auditor = can(access, ["AUDITOR"], null);
  if (!management && !finance && !auditor) redirect("/");
  preloadTopBar(access); // speed: the menu loads alongside this page's data
  const now = new Date();
  const today = manilaToday(now);
  const sp = await searchParams;
  const by: By = sp.by === "spent" ? "spent" : "recorded";
  const days = Math.min(400, Math.max(14, Math.round(Number(sp.days) || 14)));
  const from = addDays(today, -(days - 1));
  const clinics = branches.filter((b) => b.kind === "CLINIC");
  const picked = clinics.find((b) => b.code === sp.branch);
  const scopeKey = sp.branch === "company" ? "company" : picked ? picked.code : "";
  const scope: Scope = sp.branch === "company" ? "company" : picked ? picked.id : null;

  // Speed: one round of trips, all at once. The full rows only for the days shown; every other expense only as
  // amount + dates for the totals. Automatic lines (payroll, Meta ads) for up to 400 days back.
  const recentQ = (a: number, b: number) => {
    const q = supabase.from("expenses").select("id, branch_id, category_id, spent_on, amount_cents, description, payee, paid_via, receipt_paths, created_at, created_by").is("voided_at", null);
    return (by === "spent" ? q.gte("spent_on", from) : q.gte("created_at", `${from}T00:00:00+08:00`)).order("created_at", { ascending: false }).range(a, b);
  };
  const peopleP = startNow(supabase.rpc("chat_people"));
  const [{ data: catData, error: catErr }, all, recent, { data: auto }] = await Promise.all([
    supabase.from("expense_categories").select("id, organization_id, name, grp, kind, auto_source, budget_cents, sort, active").order("sort").order("name"),
    every<LightExpense>((a, b) => supabase.from("expenses").select("branch_id, spent_on, amount_cents, created_at").is("voided_at", null).order("created_at").range(a, b)),
    every<LogExpense>(recentQ),
    supabase.rpc("expense_auto", { p_from: addDays(today, -399), p_to: today }),
  ]);
  if (catErr) {
    return (<><TopBar access={access} /><main><h1>Expenses</h1>
      <div className="notice info">{catErr.code === "42P01" || catErr.code === "PGRST205" ? "The owner needs to run update-0100 in Supabase first." : "Could not load. Try again."}</div></main></>);
  }
  const cats = (catData ?? []) as (Category & { organization_id: string })[];
  const a = (auto ?? {}) as { ok?: boolean; payroll?: PayrollAuto[]; ads?: AdsAuto[]; ads_last_date?: string | null };
  // All time starts with the month of the first typed expense (Expenses went live Nov 28), so old payroll isn't counted.
  const first = all.reduce<string | null>((m, e) => (!m || e.spent_on < m ? e.spent_on : m), null);
  const start = first ? `${first.slice(0, 7)}-01` : from;
  const autos = autoRows({ today, scope, cats, branches: clinics, payroll: (a.payroll ?? []).filter((p) => p.end >= start), ads: (a.ads ?? []).filter((x) => x.d >= start.slice(0, 7)) });

  const { data: ppl } = await peopleP;
  const names = new Map<string, string>([
    ...((Array.isArray(ppl) ? ppl : []) as { id: string; name: string }[]).map((x) => [x.id, x.name] as [string, string]),
    [access.user_id, access.display_name],
  ]);
  const log = buildLog({ by, today, from, scope, branches: clinics, cats, all, recent, auto: autos, names, adsThrough: a.ads_last_date ?? null });
  const urls = await photoUrls(supabase, log.days.flatMap((d) => d.rows.flatMap((r) => r.receipts)), "expense-receipts");
  const receipts = Object.fromEntries(log.days.flatMap((d) => d.rows.filter((r) => r.receipts.length).map((r) => [r.key, r.receipts.map((path) => ({ path, url: urls.get(path) }))])));

  const asOf = `${now.toLocaleDateString("en-US", { timeZone: "Asia/Manila", weekday: "short", month: "short", day: "numeric" })}, ${now.toLocaleTimeString("en-US", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" })}`;
  const tabs = [{ key: "", label: "All branches" }, ...clinics.map((b) => ({ key: b.code, label: b.name })), { key: "company", label: "Company-wide" }];
  const opts: CatOpt[] = cats.filter((c) => c.kind !== "AUTO" && c.active).map((c) => ({ id: c.id, name: c.name, grp: c.grp }));
  return (
    <>
      <TopBar access={access} />
      <AllEntriesView by={by} days={days} today={today} asOf={asOf} scope={scopeKey} tabs={tabs} log={log} receipts={receipts}
        canManage={management || finance} org={cats[0]?.organization_id ?? ""} cats={opts}
        branches={clinics.map((b) => ({ id: b.id, name: b.name, code: b.code }))} ok={sp.ok?.slice(0, 200)} err={sp.err?.slice(0, 200)} />
    </>
  );
}
