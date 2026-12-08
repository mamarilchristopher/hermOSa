import Link from "next/link";
import { Tabs } from "@/components/Controls";
import { redirect } from "next/navigation";
import { loadApprovedTotals, mergeApprovedDays } from "@/lib/approvedSales";
import { requireAccess, errorText } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { BranchDays, SalesView } from "@/components/SalesView";
import { isIsoDate, manilaToday } from "@/lib/dates";
import { PreV1Note } from "@/components/PreV1";
import { computeInsights, fetchStart, resolvePeriod, sortBranches, type BranchInfo, type DayRow, type ZeroMark } from "@/lib/insights";

type Daily =
  | { ok: true; consolidated: boolean; branches: BranchInfo[]; days: DayRow[]; closed: ZeroMark[] }
  | { ok: false; error: string };

const PRESETS = [
  ["month", "This month"],
  ["lastmonth", "Last month"],
  ["ytd", "Year to date"],
  ["12m", "Last 12 months"],
  ["v1", "Since v1"],
] as const;

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ p?: string; start?: string; end?: string; branch?: string }> }) {
  const { supabase, access } = await requireAccess();
  preloadTopBar(access); // speed: the menu loads alongside this page's data
  // Sales figures are for management; everyone else starts on their own Home page.
  if (!access.grants.some((g) => ["OWNER", "FINANCE", "AUDITOR", "MANAGER"].includes(g.role))) redirect("/me");
  const sp = await searchParams;
  const today = manilaToday();
  const period = resolvePeriod(sp.p, isIsoDate(sp.start) ? sp.start : undefined, isIsoDate(sp.end) ? sp.end : undefined, today);
  // v1.12.1: from Nov 25 the approved Service log totals count, as on Home, Daily sales and Business.
  const [{ data }, approved] = await Promise.all([
    supabase.rpc("historical_sales_daily", { p_start: fetchStart(period), p_end: period.end }),
    loadApprovedTotals(supabase, period.end),
  ]);
  const daily = (data ?? { ok: false, error: "UNKNOWN" }) as Daily;
  if (daily.ok) {
    const ids = new Set(daily.branches.map((b) => b.id));
    daily.days = mergeApprovedDays(daily.days, fetchStart(period), period.end, approved).filter((d) => ids.has(d[0]));
  }
  const allBranches = daily.ok ? sortBranches(daily.branches) : [];
  // Drill-down: ?branch=CODE shows one branch on its own.
  const focus = daily.ok ? allBranches.find((b) => b.code === sp.branch) : undefined;
  if (daily.ok) daily.branches = focus ? [focus] : allBranches;
  const bq = focus ? `&branch=${focus.code}` : "";
  const { count: pending } = await supabase.from("import_batches").select("id", { count: "exact", head: true }).eq("state", "STAGED");

  const q = `p=${period.key}&start=${period.start}&end=${period.end}${bq}`;
  const header = (
    <>
      <div className="periods card">
        <div className="segmented" role="tablist" aria-label="Period">
          {PRESETS.map(([k, label]) => (
            <Link key={k} href={`/?p=${k}${bq}`} className={period.key === k ? "on" : ""} aria-current={period.key === k ? "page" : undefined}>{label}</Link>
          ))}
        </div>
        <form>
          <input type="hidden" name="p" value="custom" />
          {focus && <input type="hidden" name="branch" value={focus.code} />}
          <input type="date" name="start" defaultValue={period.start} aria-label="From" />
          <span className="muted">to</span>
          <input type="date" name="end" defaultValue={period.end} max={today} aria-label="To" />
          <button type="submit" className="secondary">Show</button>
        </form>
      </div>
    </>
  );

  if (!daily.ok) {
    return (
      <>
        <TopBar access={access} />
        <main><h1>Sales</h1>{header}<div className="notice error">{errorText(daily.error)}</div></main>
      </>
    );
  }
  if (daily.branches.length === 0) {
    return (
      <>
        <TopBar access={access} />
        <main><h1>Sales</h1><div className="notice info">You don't have sales access to any branch yet.</div></main>
      </>
    );
  }

  const ins = computeInsights({ period, today, branches: daily.branches, days: daily.days, closed: daily.closed });
  const anyData = daily.branches.some((b) => b.first_date);
  const whole = !focus && (daily.consolidated || daily.branches.length > 1);
  const throughText = ins.compareEnd < period.start ? "no complete days yet" : `${period.start} to ${ins.compareEnd}`;

  return (
    <>
      <TopBar access={access} />
      <main>
        <h1>{whole ? "Sales: All Branches" : `Sales: ${daily.branches[0].name}`}</h1>
        <p className="muted small">
          {period.label} · {throughText} (Manila, today not counted until it's recorded) · from Nov 25: approved Service log entries
        </p>
        {/* v0.98.1: branch choice as tabs, the Service log pattern (was a row of small links). */}
        {allBranches.length > 1 && (
          <div className="branch-tabs-row">
            <Tabs tabs={[{ href: `/?p=${period.key}&start=${period.start}&end=${period.end}`, label: "All branches", on: !focus },
              ...allBranches.map((b) => ({ href: `/?p=${period.key}&start=${period.start}&end=${period.end}&branch=${b.code}`, label: b.name, on: focus?.id === b.id }))]} />
          </div>
        )}
        {header}
        <PreV1Note start={period.start} />
        {(pending ?? 0) > 0 && (
          <div className="notice info">
            {pending} upload{pending! > 1 ? "s are" : " is"} waiting for sign-off and not counted. <Link href="/imports">Review</Link>
          </div>
        )}
        {!anyData && <div className="notice info">No sales recorded for these dates yet.</div>}

        {anyData && <SalesView ins={ins} whole={whole} q={q} />}
        {anyData && !whole && <BranchDays ins={ins} days={daily.days} marks={daily.closed} />}
      </main>
    </>
  );
}
