import { sortBranchDays } from "@/lib/insights";
import Link from "next/link";
import { redirect } from "next/navigation";
import { branchesFor, requireAccess } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { dayText, loadSignoffs, SignoffCards, type Day } from "../Signoffs";

/** v0.106.4 (CHRIS Nov 28): the "Commission sign-off overdue" chips open here. Only the overdue entries of that branch and
 *  day (or of every overdue day), each with what's needed to decide and Approve / Reject. Nothing else. */
export default async function OverdueSignoffs({ searchParams }: { searchParams: Promise<{ date?: string; branch?: string }> }) {
  const { supabase, access, branches } = await requireAccess();
  preloadTopBar(access); // speed: the menu loads alongside this page's data
  const sp = await searchParams;
  if (branchesFor(access, branches, ["OWNER", "MANAGER"]).length === 0) redirect("/services");
  const { data: od } = await supabase.rpc("overdue_commission_days");
  const allDays = sortBranchDays((Array.isArray(od) ? od : []) as Day[]);
  // A chip names one branch and day: show only that. With no chip (or "+N more days"), every overdue day.
  const picked = !!(sp.date && sp.branch);
  const one = allDays.filter((d) => d.date === sp.date && d.code === sp.branch);
  const days = picked ? one : allDays;
  const others = allDays.length - one.length;
  const pickedName = branches.find((b) => b.code === sp.branch)?.name.replace(/ \(.*\)$/, "") ?? "This branch";

  const data = await loadSignoffs(supabase, access, days);
  const { groups, count } = data;
  const branchName = new Map(days.map((d) => [d.branch_id, d.name.replace(/ \(.*\)$/, "")]));

  return (
    <>
      <TopBar access={access} />
      <main className="overdue-page">
        <h1>Overdue sign-off</h1>
        <p className="muted small">
          {picked ? `${pickedName} · ${sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? dayText(sp.date) : ""} · ${count === 0 ? "all signed off" : `${count} ${count === 1 ? "entry" : "entries"} waiting`}`
            : count === 0 ? "Nothing overdue."
            : `${count} ${count === 1 ? "entry" : "entries"} waiting, by branch (Main, Fairview, Sta. Maria, Marikina), oldest first`}
        </p>
        {count === 0 && (
          <p className="overdue-done">
            {picked && others > 0 && <Link className="button" href="/services/overdue">{others} more overdue {others === 1 ? "day" : "days"}</Link>}
            <Link className="button secondary" href="/me">Back to Home</Link>
          </p>
        )}
        {groups.map(({ d, list }) => (
          <section key={`${d.branch_id}-${d.date}`} className="overdue-group">
            {!picked && <h2>{branchName.get(d.branch_id)} · {dayText(d.date)}</h2>}
            <SignoffCards list={list} data={data} access={access} />
          </section>
        ))}
      </main>
    </>
  );
}
