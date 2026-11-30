import Link from "next/link";
import { redirect } from "next/navigation";
import { branchesFor, requireAccess } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { ControlBar, Tabs } from "@/components/Controls";
import { centsToPhp } from "@/lib/csv";
import { manilaToday } from "@/lib/dates";
import { sortBranches } from "@/lib/insights";
import { dayText, loadSignoffs, SignoffCards, type Day } from "../Signoffs";

/** v0.107.1 (CHRIS Nov 30): Home's "+₱X waiting sign-off" note and the branch "Waiting for sign-off" cards open here.
 *  ONLY the day's entries still waiting for sign-off (all branches, or one), each with Approve / Reject. Nothing else. */
export default async function WaitingSignoffs({ searchParams }: { searchParams: Promise<{ date?: string; branch?: string }> }) {
  const { supabase, access, branches } = await requireAccess();
  preloadTopBar(access);
  const sp = await searchParams;
  const mine = sortBranches(branchesFor(access, branches, ["OWNER", "MANAGER"]).filter((b) => b.kind === "CLINIC"));
  if (mine.length === 0) redirect("/services");
  const today = manilaToday();
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date <= today ? sp.date : today;
  const all: Day[] = mine.map((b) => ({ branch_id: b.id, code: b.code, name: b.name, date, pending: 0 }));
  const data = await loadSignoffs(supabase, access, all);
  const picked = all.find((d) => d.code === sp.branch);
  const groups = picked ? data.groups.filter((g) => g.d.branch_id === picked.branch_id) : data.groups;
  const count = groups.reduce((n, g) => n + g.list.length, 0);
  const cents = groups.reduce((n, g) => n + g.list.reduce((s, l) => s + [l, ...(data.kids.get(l.id) ?? [])].reduce((x, k) => x + Number(k.amount_paid_cents), 0), 0), 0);
  const short = (n: string) => n.replace(/ \(.*\)$/, "");
  const href = (code?: string) => `/services/waiting?date=${date}${code ? `&branch=${code}` : ""}`;
  // Branch buttons: only branches with something waiting (plus the one picked), each with its count.
  const tabs = [{ href: href(), label: `All branches · ${data.count}`, on: !picked },
    ...all.filter((d) => d.branch_id === picked?.branch_id || data.groups.some((g) => g.d.branch_id === d.branch_id)).map((d) => {
      const n = data.groups.find((g) => g.d.branch_id === d.branch_id)?.list.length ?? 0;
      return { href: href(d.code), label: `${short(d.name)} · ${n}`, on: d.branch_id === picked?.branch_id };
    })];

  return (
    <>
      <TopBar access={access} />
      <main className="overdue-page">
        <h1>Waiting for sign-off</h1>
        <p className="muted small">
          {picked ? `${short(picked.name)} · ` : ""}{dayText(date)}{date === today ? " (today)" : ""} · {count === 0 ? "all signed off" : `${count} ${count === 1 ? "entry" : "entries"} · ${centsToPhp(cents)}`}
        </p>
        {tabs.length > 2 && <ControlBar><Tabs tabs={tabs} /></ControlBar>}
        {count === 0 && (
          <p className="overdue-done">
            {picked && data.count > 0 && <Link className="button" href={href()}>{data.count} more waiting at other branches</Link>}
            <Link className="button secondary" href={date === today ? "/me" : `/me?day=${date}`}>Back to Home</Link>
          </p>
        )}
        {groups.map(({ d, list }) => (
          <section key={d.branch_id} className="overdue-group">
            {!picked && <h2>{short(d.name)} · {list.length} waiting</h2>}
            <SignoffCards list={list} data={data} access={access} />
          </section>
        ))}
      </main>
    </>
  );
}
