import Link from "next/link";
import { requireAccess } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { isIsoDate, manilaToday } from "@/lib/dates";
import { addDays, weekday } from "@/lib/insights";
import { DOW, LEAVE_TEXT, mondayOf, shortDate, timeLabel, weekDates, weekLabel, branchShort } from "@/lib/schedule";
import { normalizeRules, checkWeek } from "@/lib/scheduleAuto";
import { RulesForm } from "./Forms";
import { BranchWeek, WeekGrid, WeekButtons, PatternForm, RequestForm, DecideForm, CancelForm, RespondSwapForm } from "./Forms";

export type Person = { id: string; name: string; position: string | null; branch_id: string | null; can_edit: boolean; csr?: boolean; nick?: string | null;
  pattern: { branch_id: string; days_off: number[]; start: string; end: string } | null };
export type Shift = { employee_id: string; date: string; off: boolean; branch_id: string | null; start: string | null; end: string | null; state: "DRAFT" | "PUBLISHED"; note: string | null; leave: "VL" | "SL" | "ABSENT" | null };
type Req = { id: string; kind: "SWAP" | "DAY_OFF"; employee_id: string; name: string; date: string; other_employee_id: string | null; other_name: string | null;
  other_date: string | null; reason: string | null; mine: boolean; can_decide: boolean; can_respond?: boolean; coworker_state?: "WAITING" | "ACCEPTED" | "DECLINED" | null };
type Week = { me: string | null; people: Person[]; shifts: Shift[]; requests: Req[] };

const dayName = (d: string) => `${DOW[weekday(d)]}, ${shortDate(d)}`;

export default async function SchedulePage({ searchParams }: { searchParams: Promise<{ week?: string; view?: string }> }) {
  const { supabase, access, branches } = await requireAccess();
  preloadTopBar(access); // speed: the menu loads alongside this page's data
  const sp = await searchParams;
  const today = manilaToday();
  const monday = mondayOf(isIsoDate(sp.week) ? sp.week : today);
  const dates = weekDates(monday);
  const [{ data, error }, { data: rulesRaw }] = await Promise.all([
    supabase.rpc("week_schedule", { p_monday: monday }),
    supabase.rpc("schedule_rules"), // errors (before update-0025) mean the default rules
  ]);
  // The schedule is for CMAs at the clinics only (CHRIS, Nov 25): no WFH, no switched-off branches like Test.
  const clinics = branches.filter((b) => b.kind === "CLINIC" && b.active !== false).map((b) => ({ id: b.id, name: branchShort(b.name) }));
  const places = clinics;

  if (error) {
    return (<><TopBar access={access} /><main><h1>Schedule</h1>
      <div className="notice info">{error.code === "PGRST202" ? "The owner needs to run update-0022 in Supabase first." : "Could not load the schedule. Try again."}</div></main></>);
  }
  const w = data as Week;
  const scheduler = w.people.some((p) => p.can_edit);
  const rules = normalizeRules(rulesRaw, clinics.map((b) => b.id));
  const editable = w.people.filter((p) => p.can_edit && !p.csr); // CSRs (WFH) don't count toward clinic staffing
  const warnings = scheduler ? checkWeek({ dates, people: editable.map((p) => ({ id: p.id, name: p.nick || p.name.split(" ")[0] })), branches: clinics,
    shifts: w.shifts.filter((s) => editable.some((p) => p.id === s.employee_id)), rules, dayLabel: dayName }) : [];
  const drafts = w.shifts.filter((s) => s.state === "DRAFT").length;
  const published = w.shifts.filter((s) => s.state === "PUBLISHED").length;
  const myDays = w.me ? w.shifts.filter((s) => s.employee_id === w.me && s.state === "PUBLISHED").sort((a, b) => a.date.localeCompare(b.date)) : [];
  const bname = (id: string | null) => places.find((b) => b.id === id)?.name ?? "";
  const byPerson = sp.view === "person";
  const link = (m: string, v = byPerson ? "person" : "") => `/schedule?week=${m}${v ? `&view=${v}` : ""}`;
  const thisMonday = mondayOf(today);

  // Request form options: my working days (to swap), my days off (to work instead), and who works each day.
  const future = (s: Shift) => s.date >= today;
  const workDays = myDays.filter((s) => !s.off && future(s)).map((s) => ({ date: s.date, label: dayName(s.date) }));
  const offDays = myDays.filter((s) => s.off && future(s)).map((s) => ({ date: s.date, label: dayName(s.date) }));
  const others = w.people.filter((p) => p.id !== w.me).map((p) => ({ id: p.id, name: p.name,
    days: Object.fromEntries(w.shifts.filter((s) => s.employee_id === p.id && s.state === "PUBLISHED").map((s) => [s.date, s.off ? "Off" : `${bname(s.branch_id)} ${timeLabel(s.start)}`])) }));

  const decide = w.requests.filter((r) => r.can_decide);
  const answer = w.requests.filter((r) => r.can_respond);
  const mine = w.requests.filter((r) => !r.can_decide && !r.can_respond);
  const reqText = (r: Req) => r.kind === "SWAP"
    ? r.other_date
      ? `${r.name} wants to trade days off with ${r.other_name}: ${r.name.split(" ")[0]} works ${dayName(r.date)} and takes ${dayName(r.other_date)} off`
      : `${r.name} wants to swap ${dayName(r.date)} with ${r.other_name}`
    : `${r.name} wants to work ${dayName(r.date)} and take ${r.other_date ? dayName(r.other_date) : ""} off instead`;

  return (
    <>
      <TopBar access={access} />
      <main>
        <h1>Schedule</h1>
        <p className="muted small">{scheduler
          ? "Fill the week from everyone's usual schedule, adjust any day, then publish. Staff see the week once it's published."
          : "The approved schedule for every branch, view only. Ask here to trade days off or swap a day with a coworker (they accept, then an owner approves), or to move your day off."}</p>

        {answer.length > 0 && (
          <div className="card">
            <h2>A coworker asked you to swap</h2>
            <ul className="plain-list req-list">
              {answer.map((r) => (
                <li key={r.id}>
                  <div><strong>{reqText(r)}</strong>{r.reason && <div className="small muted">“{r.reason}”</div>}
                    <div className="small muted">If you accept, an owner or the General Manager approves it next.</div></div>
                  <RespondSwapForm id={r.id} />
                </li>
              ))}
            </ul>
          </div>
        )}

        {decide.length > 0 && (
          <div className="card">
            <h2>Waiting for your approval</h2>
            <ul className="plain-list req-list">
              {decide.map((r) => (
                <li key={r.id}>
                  <div><strong>{reqText(r)}</strong>{r.reason && <div className="small muted">“{r.reason}”</div>}</div>
                  <DecideForm id={r.id} />
                </li>
              ))}
            </ul>
          </div>
        )}

        {w.me && myDays.length > 0 && (
          <div className="card">
            <h2>My week</h2>
            <div className="my-week">
              {dates.map((d) => {
                const s = myDays.find((x) => x.date === d);
                return (
                  <div key={d} className={`my-day ${s?.off ? "off" : ""} ${d === today ? "today" : ""}`}>
                    <span className="small muted">{DOW[weekday(d)]} {Number(d.slice(8))}</span>
                    <strong>{!s ? "–" : s.leave ? LEAVE_TEXT[s.leave] : s.off ? "Day off" : bname(s.branch_id)}</strong>
                    {s && !s.off && <span className="small">{timeLabel(s.start)} – {timeLabel(s.end)}</span>}
                    {s?.note && <span className="small muted">{s.note}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <section className="card sched-card">
          <div className="sched-head">
            <div className="sched-nav">
              <Link className="nav-arrow" href={link(addDays(monday, -7))} aria-label="Previous week">‹</Link>
              <div className="week-title">
                <strong>{weekLabel(monday)}</strong>
                <span className="small muted">{monday === thisMonday ? "This week" : monday === addDays(thisMonday, 7) ? "Next week" : monday < thisMonday ? "Past week" : "Upcoming"}
                  {monday !== thisMonday && <> · <Link href={link(thisMonday)}>Go to this week</Link></>}</span>
              </div>
              <Link className="nav-arrow" href={link(addDays(monday, 7))} aria-label="Next week">›</Link>
            </div>
            <div className="sched-tools">
              {!scheduler && <span className="pill">View only</span>}
              {scheduler && (drafts > 0 ? <span className="pill STAGED">{drafts} day{drafts === 1 ? "" : "s"} not published</span> : published > 0 ? <span className="pill PUBLISHED">Published</span> : <span className="pill">Not planned yet</span>)}
              <div className="segmented view-toggle" aria-label="View">
                <Link className={!byPerson ? "on" : ""} href={link(monday, "")}>By branch</Link>
                <Link className={byPerson ? "on" : ""} href={link(monday, "person")}>By person</Link>
              </div>
            </div>
          </div>
          {w.people.length > 0 && (w.shifts.length > 0 || scheduler) ? (
            byPerson ? <WeekGrid dates={dates} today={today} people={w.people} shifts={w.shifts} branches={places} me={w.me} />
              : <BranchWeek dates={dates} today={today} people={w.people} shifts={w.shifts} branches={places} me={w.me} />
          ) : <p className="muted" style={{ margin: "8px 0 0" }}>The schedule for this week isn&apos;t published yet.</p>}
          {scheduler && warnings.length > 0 && (
            <div className="notice warn sched-warn">
              <strong>Check before publishing</strong>
              <ul>{warnings.slice(0, 8).map((x) => <li key={x}>{x}</li>)}{warnings.length > 8 && <li>and {warnings.length - 8} more</li>}</ul>
            </div>
          )}
          {scheduler && <WeekButtons monday={monday} drafts={drafts} empty={w.shifts.length === 0} />}
        </section>

        {w.me && (workDays.length > 0 || offDays.length > 0) && (
          <div className="card">
            <h2>Ask for a change</h2>
            <RequestForm workDays={workDays} offDays={offDays} others={others} />
          </div>
        )}

        {mine.length > 0 && (
          <div className="card">
            <h2>Requests in progress</h2>
            <ul className="plain-list req-list">
              {mine.map((r) => (
                <li key={r.id}>
                  <div><strong>{reqText(r)}</strong>{r.reason && <div className="small muted">“{r.reason}”</div>}
                    <div className="small muted">{r.kind !== "SWAP" ? "Waiting for a manager"
                      : r.coworker_state === "ACCEPTED" ? `${r.other_name?.split(" ")[0] ?? "Your coworker"} accepted. Waiting for an owner or the General Manager`
                      : `Waiting for ${r.other_name?.split(" ")[0] ?? "your coworker"} to accept`}</div></div>
                  {r.mine && <CancelForm id={r.id} />}
                </li>
              ))}
            </ul>
          </div>
        )}

        {scheduler && (
          <details className="card patterns">
            <summary><h2>Rules for Suggest a week</h2><span className="small muted">Fewest people per branch each day, and days off per person</span></summary>
            <RulesForm rules={rules} branches={clinics} />
          </details>
        )}

        {scheduler && (
          <details className="card patterns">
            <summary><h2>Usual schedules</h2><span className="small muted">Home branch, days off and hours used to fill a new week</span></summary>
            <ul className="plain-list pattern-list">
              {w.people.filter((p) => p.can_edit).map((p) => (
                <li key={p.id}>
                  <div className="pattern-who"><strong>{p.name}</strong>{p.position && <span className="small muted"> · {p.position}</span>}
                    {!p.pattern && <span className="pill STAGED">Not set</span>}</div>
                  <PatternForm employee={p.id} pattern={p.pattern} homeBranch={p.branch_id} branches={places} />
                </li>
              ))}
            </ul>
          </details>
        )}
      </main>
    </>
  );
}
