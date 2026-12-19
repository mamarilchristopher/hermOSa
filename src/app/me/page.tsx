import { visitNames } from "@/lib/visitNames";
import Link from "next/link";
import { HermosappCard } from "@/components/Hermosapp";
import { can, requireAccess } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { Reveal } from "@/components/Reveal";
import { centsToPhp } from "@/lib/csv";
import { manilaToday } from "@/lib/dates";
import { startNow } from "@/lib/startNow";
import { monthEnd, monthLabel, monthStart } from "@/lib/insights";
import { ROLE_TEXT } from "@/lib/commission";
import { markNoticesRead } from "./actions";
import { ManagerHome, TodoCard, type Todo } from "./ManagerHome";
import { countArrivals, type ArrivalBooking, type BranchCount } from "@/lib/arrivals";
import type { DutyRow } from "@/components/OnDuty";
import type { Ir } from "@/lib/incidents";
import { branchShort, timeLabel } from "@/lib/schedule";
import { loadFaces } from "@/lib/dutyFaces";
import { noticeButton, noticeHref } from "@/lib/noticeLink";
import { loadApprovedTotals, mergeApprovedSales } from "@/lib/approvedSales";
import { computeDay, computeGlance, cutoffEnd, dayLabel, glanceFetchStart, type StatusDay } from "@/lib/homeGlance";
import { addDays, sortBranches } from "@/lib/insights";
import { missingRequired, type Details } from "@/lib/employeeDetails";
import { tracker, type NteList, nteId } from "@/lib/nte";
import { NteDeadline, NteExplainForm } from "../nte/Forms";
import { HomeBookings, loadHomeBookings } from "./HomeBookings";
import { HomeTardiness } from "./HomeTardiness";
import { IconCamera, IconMegaphone, IconWarning } from "@/components/Icons";
import { doubleEntries } from "@/lib/doubleEntries";

type Signoffs = { to_sign: { count: number; oldest: string | null }; mine: { count: number; oldest: string | null } };
type DailyStatus = { ok: boolean; branches?: { id: string; code: string; name: string }[]; days?: StatusDay[];
  corrections?: { id: string; mine: boolean }[] };

/** The management Home: today's and yesterday's sales, the month, and who's on duty. To-dos live in the bell (src/lib/todos.ts). */
async function managementHome(supabase: Awaited<ReturnType<typeof requireAccess>>["supabase"], today: string, viewDay: string) {
  // Speed (v0.106.13): every read here goes out at once. The approved totals and the day's counts don't need the sales
  // status first (the day shown comes from the link and today alone), and the faces need only the duty list.
  const viewArg = /^\d{4}-\d{2}-\d{2}$/.test(viewDay) ? viewDay : today;
  const viewDate = computeDay(viewArg, today, [], []).date; // same rule as below: a day outside the fetched range shows today
  const dutyP = startNow(supabase.rpc("on_duty", { p_date: today })); // errors (before update-0022) mean no On Duty card
  const [{ data: st }, { data: dutyData }, bookings, totals, faces, counts] = await Promise.all([
    supabase.rpc("daily_sales_status", { p_start: glanceFetchStart(today), p_end: today }),
    dutyP,
    loadHomeBookings(supabase, today, true), // CHRIS Nov 26: today's bookings at every branch, live on Home
    loadApprovedTotals(supabase, today),
    dutyP.then(({ data }) => (Array.isArray(data) && data.length ? loadFaces(supabase, data as DutyRow[]) : {})),
    branchCounts(supabase, viewDate),
  ]);
  const s = (st ?? { ok: false }) as DailyStatus;
  if (!s.ok) return null;
  const days = mergeApprovedSales(s.days ?? [], today, totals);
  const sb = sortBranches(s.branches ?? []);
  const g = computeGlance(today, sb, days);
  const view = computeDay(viewArg, today, sb, days);
  const duty = Array.isArray(dutyData) ? (dutyData as DutyRow[]) : null;
  return { g, view, duty, faces, bookings, counts };
}

/** Per branch: clients and services logged that day, bookings marked Arrived, and arrived bookings not yet logged (src/lib/arrivals.ts). */
async function branchCounts(supabase: Awaited<ReturnType<typeof requireAccess>>["supabase"], day: string): Promise<Record<string, BranchCount>> {
  const [{ data: logs }, { data: bks }] = await Promise.all([
    supabase.from("service_logs").select("id, branch_id, client_name, booking_id, services(is_meds)").eq("service_date", day).neq("state", "REJECTED").limit(2000),
    supabase.from("bookings").select("id, branch_id, client_name, waiver_name").eq("appointment_date", day).in("status", ["ARRIVED", "DONE"]).limit(2000),
  ]);
  type L = { id: string; branch_id: string; client_name: string | null; booking_id: string | null; services: { is_meds: boolean } | { is_meds: boolean }[] | null };
  return countArrivals(((logs ?? []) as L[]).map((l) => ({ ...l, is_meds: !!(Array.isArray(l.services) ? l.services[0] : l.services)?.is_meds })),
    (bks ?? []) as ArrivalBooking[]);
}

type Notice = { id: string; kind?: string; title: string; body: string | null; link: string | null; created_at: string; read_at: string | null };
const when = (iso: string) => new Date(iso).toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const ROLE_LABEL: Record<string, string> = {
  OWNER: "Owner", FINANCE: "Finance", MANAGER: "Manager", CASHIER: "Front desk", HR: "HR",
  MARKETING: "Marketing", CLINICIAN: "Clinician", INVENTORY: "Inventory", AUDITOR: "Auditor",
};

type Line = { role: string; amount_cents: number; service_logs: { service_date: string; state: string; photos_due?: boolean; services: { name: string } | null } };

/** Staff Home: your own details and, for commission staff, this month's running commission (covered until tapped). */
export default async function Me({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const viewDay = (await searchParams).day ?? "";
  const { supabase, access, branches } = await requireAccess();
  const today = manilaToday();
  const start = monthStart(today), ym = today.slice(0, 7);
  const isOwner = access.grants.some((g) => g.role === "OWNER");
  const management = access.grants.some((g) => ["OWNER", "FINANCE", "MANAGER", "AUDITOR"].includes(g.role));
  const ownerLevel = isOwner || access.grants.some((g) => g.role === "MANAGER" && g.branch_id === null);
  // Speed (v0.106.13): the management Home's sales, duty and bookings reads don't depend on anything below and nothing on
  // this page changes them, so they start now and run alongside the rest.
  const homeP = management ? managementHome(supabase, today, viewDay) : Promise.resolve(null);
  homeP.catch(() => {}); // awaited below; this only stops an early failure being reported as unhandled
  // CHRIS Dec 4 (v1.3.6): "this should be top notif on home of management. this is big problem if unchecked": the Service
  // log's logged-twice check (same client, service, session and day; last 7 days, the Service log's default) at the very
  // top of Home for owners, the GM and branch managers. Only branches they can see (RLS); shown only while there are any.
  const approverHome = access.grants.some((g) => g.role === "OWNER" || g.role === "MANAGER");
  const doublesP = approverHome
    ? startNow(supabase.from("service_logs").select("id, client_name, service_id, session_no, service_date, state, created_at, log_no, merged_into, branch_id")
      .gte("service_date", addDays(today, -6)).lte("service_date", today).neq("state", "REJECTED"))
    : Promise.resolve({ data: null });
  const [{ data: emp }, { data: user }, { data: subs }, { data: noticeData }] = await Promise.all([
    supabase.from("employees").select("id, uid, full_name, branch_id, position, commission_eligible, active").eq("app_user_id", access.user_id).maybeSingle(),
    supabase.from("app_users").select("uid, email, joined_at").eq("id", access.user_id).maybeSingle(),
    supabase.from("employee_detail_submissions").select("state, note, data").eq("user_id", access.user_id).neq("state", "SUPERSEDED")
      .order("submitted_at", { ascending: false }).limit(1),
    supabase.from("notifications").select("id, kind, title, body, link, created_at, read_at").order("created_at", { ascending: false }).limit(15),
  ]);
  const notices = (noticeData ?? []) as Notice[];
  const unread = notices.filter((n) => !n.read_at).length;
  const detailState = subs?.[0]?.state as string | undefined;
  // Sent before new required fields were added: ask only for what's missing.
  const missing = detailState === "APPROVED" || detailState === "PENDING" ? missingRequired((subs?.[0]?.data ?? {}) as Details) : [];
  const missingTodo: Todo | null = missing.length ? { text: `Your employee details need ${missing.length <= 3 ? missing.map((f) => f.label.replace(/\s*\(.*\)/, "")).join(", ") : `${missing.length} more items`}. Please add them`, href: "/me/details" } : null;
  // Speed (v0.106.13): the reads below don't depend on each other, so they go out together. The two saves on load
  // (promo notice, automatic IRs) still run in the same order, and the NTE lists and the menu are read after them as before.
  const savesThenNtes = (async () => {
    if (ownerLevel) await supabase.rpc("promo_week_notice"); // Mondays: "promo ideas are ready" (errors before update-0086 are ignored)
    await supabase.rpc("run_nte_deadlines"); // issues the automatic IRs that are due (errors before update-0032 are ignored)
    preloadTopBar(access); // the menu's badges are read after the saves, so they include any notice just sent
    // Late NTEs waiting for my explanation (shown as boxes at the top), and the owner/GM tardiness tracker.
    return Promise.all([
      emp ? supabase.from("late_ntes").select("id, nte_no, work_date, shift_start, time_in, late_minutes, respond_by, ir_id").eq("employee_id", emp.id).eq("state", "OPEN").order("work_date")
        : Promise.resolve({ data: [] }),
      ownerLevel ? supabase.rpc("late_nte_list", { p_month: `${today.slice(0, 7)}-01`, p_employee: null }) : Promise.resolve({ data: null }),
    ]);
  })();
  const [{ data }, home, staffBookings, [{ data: myNteData }, { data: trackData }], [{ data: mgmtChat }, { data: chatUnread }], { data: dueData }] = await Promise.all([
    emp?.commission_eligible
      ? supabase.from("commission_lines").select("role, amount_cents, service_logs!inner(service_date, state, photos_due, services(name))")
        .eq("employee_id", emp.id).gte("service_logs.service_date", start).lte("service_logs.service_date", monthEnd(start))
      : Promise.resolve({ data: [] }),
    homeP,
    // CHRIS Nov 26: every employee's Home has the live Bookings board (management gets it inside ManagerHome).
    management ? Promise.resolve(null) : loadHomeBookings(supabase, today, can(access, ["CSR", "OWNER", "MANAGER"], null)),
    savesThenNtes,
    // Team chat on Home (update-0049+, CHRIS Nov 26): messages from management stand out; other unread messages are counted.
    Promise.all([
      ownerLevel ? Promise.resolve({ data: [] }) : supabase.rpc("chat_mgmt_unread"),
      supabase.rpc("chat_unread"),
    ]),
    // Client photos and waivers I still owe (update-0054): always urgent on Home.
    emp ? supabase.rpc("my_photos_due") : Promise.resolve({ data: null }),
  ]);
  const lines = (data ?? []) as unknown as Line[];
  // update-0054: entries still missing client photos don't count until they're added.
  const sum = (state: string) => lines.filter((l) => l.service_logs.state === state && !l.service_logs.photos_due).reduce((s, l) => s + Number(l.amount_cents), 0);
  const approved = sum("APPROVED"), waiting = sum("PENDING");
  // Commission earned today, approved or still waiting (CHRIS Nov 26). Today's lines are in this month's list.
  const todayIso = manilaToday();
  const todayCents = lines.filter((l) => l.service_logs.service_date === todayIso && l.service_logs.state !== "REJECTED").reduce((s, l) => s + Number(l.amount_cents), 0);
  const showToday = todayIso >= start && todayIso <= monthEnd(start);
  const held = lines.filter((l) => l.service_logs.state !== "REJECTED" && l.service_logs.photos_due).reduce((s, l) => s + Number(l.amount_cents), 0);
  const recent = lines.filter((l) => l.service_logs.state !== "REJECTED")
    .sort((a, b) => b.service_logs.service_date.localeCompare(a.service_logs.service_date)).slice(0, 5);
  const branchName = Object.fromEntries(branches.map((b) => [b.id, b.name]));
  const scope = access.grants.map((g) => `${ROLE_LABEL[g.role] ?? g.role}, ${g.branch_id ? branchName[g.branch_id] ?? "branch" : "all branches"}`);
  const first = (emp?.full_name || access.display_name).trim().split(/\s+/)[0];
  const logger = access.grants.some((g) => ["OWNER", "FINANCE", "MANAGER", "CASHIER", "CLINICIAN", "HR", "AUDITOR"].includes(g.role));
  const myNtes = (myNteData ?? []) as { id: string; nte_no: number; work_date: string; shift_start: string; time_in: string; late_minutes: number; respond_by?: string | null; ir_id?: string | null }[];
  const fromMgmt = Array.isArray(mgmtChat) ? (mgmtChat as { id: string; room_id: string; sender: string; room_name: string | null; text: string }[]) : [];
  const otherUnread = Math.max(0, (typeof chatUnread === "number" ? chatUnread : 0) - fromMgmt.length);
  const photosDue = (Array.isArray(dueData) ? dueData : []) as { id: string; date: string; client: string | null; service: string | null; branch: string; amount: number }[];
  // v0.106.6: who can mark a booking's arrival (bookers, and the branch's staff) and log its sale, per branch.
  const clinicIds = branches.filter((b) => b.kind === "CLINIC").map((b) => b.id);
  const bookerAll = can(access, ["CSR", "OWNER"], null) || can(access, ["MANAGER"], null);
  const markable = clinicIds.filter((id) => bookerAll || can(access, ["MANAGER", "CLINICIAN", "CASHIER"], id));
  const loggable = clinicIds.filter((id) => can(access, ["OWNER", "FINANCE", "MANAGER", "CASHIER", "CLINICIAN"], id));
  const homeBranches = branches.filter((b) => b.kind === "CLINIC" || b.kind === "WFH").map((b) => ({ id: b.id, name: branchShort(b.name), code: b.code }));
  const dupRows = ((await doublesP).data ?? []) as { id: string; client_name: string | null; service_id: string | null; session_no: number | null; service_date: string; state: string; created_at: string; log_no: string | null; merged_into: string | null; branch_id: string }[];
  const dupIds = new Set(dupRows.map((r) => r.id));
  const dupMap = doubleEntries(dupRows.filter((r) => !(r.merged_into && dupIds.has(r.merged_into)))); // merged visit lines aren't entries of their own
  const dupList = dupRows.filter((r) => dupMap.has(r.id)).sort((a, b) => b.service_date.localeCompare(a.service_date) || a.created_at.localeCompare(b.created_at));
  const dupFirst = dupList[0];
  const dupBranches = [...new Set(dupList.map((r) => r.branch_id))];
  const dupHref = dupFirst ? `/services?date=${dupFirst.service_date}${dupBranches.length === 1 ? `&branch=${branches.find((b) => b.id === dupFirst.branch_id)?.code ?? ""}` : ""}&entry=${dupFirst.id}#entry-${dupFirst.id}` : "";
  const tardy = trackData ? tracker((trackData as NteList).ntes, (trackData as NteList).ir_minutes) : [];

  return (
    <>
      <TopBar access={access} />
      <main>
        <h1>Hi, {first}</h1>
        <p className="muted small">{emp?.position ?? (isOwner ? "Owner" : "Staff")}{emp && ` · ${branchName[emp.branch_id]}`} · {dayLabel(today)}</p>

        {dupFirst && (
          <div className="double-alert" role="alert">
            <span className="double-alert-icon"><IconWarning size={26} /></span>
            <div className="double-alert-body">
              <strong>{dupList.length} Service log entries look logged twice</strong>
              <span>Same client, service and day in the last 7 days{dupBranches.length === 1 ? ` at ${branchName[dupFirst.branch_id] ?? "one branch"}` : `, across ${dupBranches.length} branches`}. Check the waiver and proof on each, then {ownerLevel ? "remove" : "reject"} the extra copy.</span>
            </div>
            <Link className="button danger small double-alert-go" href={dupHref}>Check the first one</Link>
          </div>
        )}
        <HermosappCard />
        {photosDue.length > 0 && (
          <div className="card nte-urgent">
            <h2>Urgent: add client photos and waiver<span className="nav-badge inline">{photosDue.length}</span></h2>
            <p className="small" style={{ margin: 0 }}>Incomplete files: your commission for these entries won&apos;t count toward your totals until the before and after photos and both waiver pages are added.</p>
            {photosDue.map((d) => (
              <div key={d.id} className="nte-box">
                <p className="small" style={{ margin: 0 }}><strong>{d.client ?? "Client"} · {d.service ?? "Service"}</strong> · {dayLabel(d.date)}</p>
                <Link className="button small" href={`/services?date=${d.date}&branch=${d.branch}&entry=${d.id}#entry-${d.id}`}><IconCamera />Add photos</Link>
              </div>
            ))}
          </div>
        )}
        {myNtes.length > 0 && (
          <div className="card nte-urgent">
            <h2>Late NTE: please explain<span className="nav-badge inline">{myNtes.length}</span></h2>
            {myNtes.map((n) => (
              <div key={n.id} className="nte-box">
                <p className="small" style={{ margin: 0 }}><strong>{nteId(n.nte_no)} · {dayLabel(n.work_date)}</strong>: your shift started {timeLabel(n.shift_start)} and you timed in{" "}
                  {new Date(n.time_in).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" })} ({n.late_minutes} minutes late).</p>
                <NteDeadline n={n} />
                <NteExplainForm id={n.id} prompt={`Why were you late, ${first}?`} />
              </div>
            ))}
          </div>
        )}
        {fromMgmt.length > 0 && (
          <div className="card chat-home-mgmt">
            <span className="mgmt-alert-tag with-ic"><IconMegaphone />Message from management</span>
            {fromMgmt.slice(0, 3).map((m) => (
              <Link key={m.id} href={`/chat/${m.room_id}`} className="chat-home-line">
                <strong>{m.sender}{m.room_name ? ` in ${m.room_name}` : ""}</strong>
                <span>{m.text}</span>
              </Link>
            ))}
            <Link className="button" href={`/chat/${fromMgmt[0].room_id}`}>Open and reply</Link>
          </div>
        )}
        {otherUnread > 0 && (
          <div className="card chat-home">
            <span><strong>{otherUnread} unread chat {otherUnread === 1 ? "message" : "messages"}</strong></span>
            <a className="button secondary small" href="/chat">Open Chat</a>
          </div>
        )}
        {staffBookings && <HomeBookings rows={staffBookings.rows} names={staffBookings.names} reviews={staffBookings.reviews} who={visitNames(staffBookings.who, access)} toFollow={staffBookings.toFollow} sold={staffBookings.sold} markable={markable} loggable={loggable} mine={emp?.branch_id ?? null} allowed={staffBookings.allowed}
          branches={sortBranches(branches.filter((b) => b.kind === "CLINIC")).map((b) => ({ id: b.id, name: branchShort(b.name), code: b.code }))} />}
        {home && <ManagerHome me={access.user_id} canLogSale={ownerLevel} counts={home.counts} g={home.g} view={home.view} duty={home.duty} faces={home.faces} branches={homeBranches}
          bookings={home.bookings && <HomeBookings rows={home.bookings.rows} names={home.bookings.names} reviews={home.bookings.reviews} who={visitNames(home.bookings.who, access)} toFollow={home.bookings.toFollow} sold={home.bookings.sold} markable={markable} loggable={loggable} branches={home.g.branches.map((x) => homeBranches.find((b) => b.id === x.id) ?? { id: x.id, name: x.name })} />}
          tardiness={ownerLevel && trackData != null && <HomeTardiness month={monthLabel(today.slice(0, 7))} ntes={(trackData as NteList).ntes} people={tardy} />} />}
        {emp?.commission_eligible && (
          <>
            <div className="grid">
              <div className="card stat hero">
                <Reveal label={`Approved commission, ${monthLabel(ym)}`} note="Signed off by your manager. This is what goes to payroll.">{centsToPhp(approved)}</Reveal>
              </div>
              {showToday && (
                <div className="card stat">
                  <Reveal label="Commission today" note="Today's entries, approved or waiting sign-off.">{centsToPhp(todayCents)}</Reveal>
                </div>
              )}
              <div className="card stat">
                <Reveal label="Waiting sign-off" note="Counts once your manager approves it.">{centsToPhp(waiting)}</Reveal>
              </div>
              {held > 0 && (
                <div className="card stat">
                  <Reveal label="Held: photos missing" note="Counts once the client photos and waiver are added.">{centsToPhp(held)}</Reveal>
                </div>
              )}
            </div>
            <p className="small muted">Only you and management can see your commission. Figures stay covered until you tap them.</p>
            {recent.length > 0 && (
              <div className="card">
                <h2>Latest this month</h2>
                <ul className="plain-list">
                  {recent.map((l, i) => (
                    <li key={i}>
                      <span>{l.service_logs.service_date.slice(5).replace("-", "/")} · {l.service_logs.services?.name}</span>
                      <span className={`tag ${l.role}`}>{ROLE_TEXT[l.role]}</span>
                      {l.service_logs.state === "PENDING" && <span className="pill STAGED">Waiting</span>}
                    </li>
                  ))}
                </ul>
                <Link href={`/people/${emp.id}`}>See every line and past months →</Link>
              </div>
            )}
          </>
        )}

        <details className="card my-details" open={!management}>
          <summary><h2>My details</h2></summary>
          <dl className="kv" style={{ borderTop: 0, paddingTop: 0 }}>
            <dt>Name</dt><dd>{emp?.full_name ?? access.display_name}</dd>
            <dt>Position</dt><dd>{emp?.position ?? (isOwner ? "Owner" : "Not set yet")}</dd>
            <dt>Home branch</dt><dd>{emp ? branchName[emp.branch_id] : isOwner ? "All branches" : "Not set yet"}</dd>
            <dt>Commission</dt><dd>{emp ? (emp.commission_eligible ? "Yes, 5% of amount paid" : "No") : isOwner ? "No" : "Not set yet"}</dd>
            <dt>App access</dt><dd>{scope.join("; ") || "None yet"}</dd>
            <dt>Login email</dt><dd>{user?.email ?? ""}</dd>
            <dt>UID</dt><dd>{emp?.uid ? <>Staff record <code className="uid" style={{ marginLeft: 0 }}>{emp.uid}</code> · </> : ""}Login account <code className="uid" style={{ marginLeft: 0 }}>{user?.uid ?? ""}</code></dd>
            <dt>Profile picture</dt><dd><Link href="/me/photo">Add or change your picture</Link></dd>
            <dt>Salary payout</dt><dd>Paid in cash by default. Bank accounts are for records only.</dd>
            {user?.joined_at && <><dt>Joined the app</dt><dd>{user.joined_at.slice(0, 10)}</dd></>}
          </dl>
          <p className="small muted" style={{ marginBottom: 0 }}>
            <Link href="/me/details">My employee details</Link>{detailState === "PENDING" ? " (waiting for approval)" : detailState === "APPROVED" ? " (approved)" : ""}.
            Something else wrong? Tell your manager or the owner.
          </p>
        </details>

        {logger && (
          <div className="card">
            <h2>Quick links</h2>
            <Link className="button" href="/services">Open the service log</Link>
          </div>
        )}
      </main>
    </>
  );
}
