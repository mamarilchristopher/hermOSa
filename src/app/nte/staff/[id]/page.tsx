import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { canApprove, requireAccess } from "@/lib/access";
import { TopBar, preloadTopBar } from "@/components/TopBar";
import { manilaToday } from "@/lib/dates";
import { monthLabel } from "@/lib/insights";
import { dayLabel } from "@/lib/homeGlance";
import { timeLabel } from "@/lib/schedule";
import { firstName, irReason, IR_MINUTES_DEFAULT, IR_NTE_COUNT, nteCount, nteId, type NteList } from "@/lib/nte";
import { CorrectTimeInForm, IssueLateIrForm, NteDeadline, NteProofs, PingNteButton, ReviewNteForm, VoidNteForm } from "../../Forms";
import { photoUrls } from "@/lib/photos";
import { Uid } from "@/components/Uid";

const STATE: Record<string, { label: string; cls: string }> = {
  OPEN: { label: "Waiting for explanation", cls: "STAGED" },
  EXPLAINED: { label: "Explained", cls: "PUBLISHED" },
  ACCEPTED: { label: "Reason accepted · doesn't count", cls: "PUBLISHED" },
  VOID: { label: "Doesn't count", cls: "REVERSED" },
};

/** One person's Late NTEs for a month, with the "issue an IR?" reminder. Management only. */
export default async function StaffNtePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ month?: string; nte?: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { supabase, access } = await requireAccess();
  const thisMonth = manilaToday().slice(0, 7);
  const sp = await searchParams;
  const ym = /^\d{4}-\d{2}$/.test(sp.month ?? "") && sp.month! <= thisMonth ? sp.month! : thisMonth;
  await supabase.rpc("run_nte_deadlines"); // automatic IRs that are due (update-0032)
  preloadTopBar(access); // speed: the menu loads alongside the rest (after the save above, so its badges include it)
  const [{ data }, { data: emp }] = await Promise.all([
    supabase.rpc("late_nte_list", { p_month: `${ym}-01`, p_employee: id }),
    supabase.from("employees").select("uid, full_name, position").eq("id", id).maybeSingle(),
  ]);
  const list = data as NteList | null;
  if (!list || !emp) notFound();
  const ntes = list.ntes.filter((n) => n.can_manage);
  const proofs = await photoUrls(supabase, ntes.flatMap((n) => n.proof_paths ?? []), "nte-proofs");
  // Pings (update-0094): read straight from the table; before the update runs this simply finds nothing.
  const open = ntes.filter((n) => n.state === "OPEN" && !n.ir_id).map((n) => n.id);
  const { data: pingRows } = open.length ? await supabase.from("late_ntes").select("id, ping_count, last_ping_at").in("id", open) : { data: null };
  const pings = new Map((pingRows ?? []).map((r: { id: string; ping_count: number; last_ping_at: string | null }) => [r.id, r]));
  // Time-in corrections (update-0109): owners and the GM can fix the recorded time; the note shows what changed.
  const canFix = canApprove(access, null);
  const live = ntes.filter((n) => n.state !== "VOID").map((n) => n.id);
  const { data: fixRows } = live.length ? await supabase.from("late_ntes").select("id, punch_id, correction_note").in("id", live) : { data: null };
  const fixRowsT = (fixRows ?? []) as { id: string; punch_id: string | null; correction_note: string | null }[];
  const fixes = new Map(fixRowsT.filter((r) => r.correction_note).map((r) => [r.id, r.correction_note!]));
  // CHRIS Dec 2: CMAs time in with a photo of the clinic biometric. When the photo was taken well before the app received it
  // (weak signal, retry), show both times and offer "Use photo time". photo_taken_at comes from the photo itself (update-0097).
  const punchIds = fixRowsT.map((r) => r.punch_id).filter((x): x is string => !!x);
  const { data: punchRows } = canFix && punchIds.length ? await supabase.from("time_punches").select("id, punched_at, photo_taken_at, photo_path").in("id", punchIds) : { data: null };
  const punchById = new Map(((punchRows ?? []) as { id: string; punched_at: string; photo_taken_at: string | null; photo_path: string | null }[]).map((r) => [r.id, r]));
  const inPhotos = await photoUrls(supabase, [...punchById.values()].map((r) => r.photo_path).filter((x): x is string => !!x), "timeclock");
  const hm = (ts: string) => new Date(ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Manila" });
  const clockText = (ts: string) => new Date(ts).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });
  const punchOf = (id: string) => { const pid = fixRowsT.find((r) => r.id === id)?.punch_id; return pid ? punchById.get(pid) : undefined; };
  /** The photo's own time, when it's 5+ minutes before the app received it on the same day. */
  const photoGap = (id: string, day: string) => {
    const p = punchOf(id);
    if (!p?.photo_taken_at) return null;
    const gap = Math.round((Date.parse(p.punched_at) - Date.parse(p.photo_taken_at)) / 60000);
    const sameDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date(p.photo_taken_at)) === day;
    return gap >= 5 && sameDay ? { taken: p.photo_taken_at, gap } : null;
  };
  if (list.ntes.length > 0 && ntes.length === 0) notFound();
  const counted = ntes.filter((n) => n.state !== "VOID" && n.state !== "ACCEPTED"); // accepted reasons don't count (update-0067)
  const notInIr = counted.filter((n) => !n.ir_id);
  const irs = [...new Set(counted.map((n) => n.ir_id).filter(Boolean))] as string[];
  const first = firstName(emp.full_name);
  const minutes = counted.reduce((t, n) => t + n.late_minutes, 0);
  const limit = list.ir_minutes ?? IR_MINUTES_DEFAULT;
  const due = notInIr.length > 0 && irReason(counted.length, minutes, limit) != null;
  const early = due && counted.length < IR_NTE_COUNT; // over the minutes limit before reaching 3 NTEs

  return (
    <>
      <TopBar access={access} />
      <main>
        <p className="small tdy-back"><Link href={`/nte/dashboard?month=${ym}`}>← Tardiness dashboard</Link><Link href={`/nte?month=${ym}`}>All Late NTEs</Link></p>
        <h1>{emp.full_name} <Uid v={emp.uid} /></h1>
        <p className="muted small">{emp.position ?? "Staff"} · Late NTEs, {monthLabel(ym)}</p>

        {counted.length > 0 && (
          <div className={`card ${due ? "nte-reminder" : ""}`}>
            {notInIr.length > 0 ? (
              <IssueLateIrForm employee={id} month={`${ym}-01`}
                question={early
                  ? `${first} has been late ${minutes} minutes this month (${nteCount(counted.length)}), more than the ${limit}-minute limit. Do you want to issue an IR?`
                  : `${first} has been issued ${nteCount(counted.length)} this month (${minutes} minutes late)${irs.length ? `, ${notInIr.length} not in an IR yet` : ""}. ${due ? "Do you want to issue an IR?" : `An IR is suggested at ${IR_NTE_COUNT} Late NTEs or more than ${limit} minutes late. You can still issue one now.`}`} />
            ) : (
              <p style={{ margin: 0 }}><strong>{first} has been issued {nteCount(counted.length)} this month.</strong> All of them are already in an IR.</p>
            )}
            {irs.length > 0 && (
              <p className="small" style={{ marginBottom: 0 }}>IRs this month: {irs.map((ir, i) => <span key={ir}>{i > 0 && ", "}<Link href={`/incidents/${ir}`}>Open IR {i + 1}</Link></span>)}</p>
            )}
          </div>
        )}

        <div className="card">
          <h2>Late NTEs ({ntes.length})</h2>
          {ntes.length === 0 ? <p className="muted" style={{ margin: 0 }}>No Late NTEs this month.</p> : (
            <ul className="plain-list nte-list">
              {ntes.map((n) => (
                <li key={n.id} id={`nte-${n.id}`} className={sp.nte === n.id ? "focused" : undefined}>
                  <div className="nte-body">
                    <span><strong><span className="uid">{nteId(n.nte_no)}</span> {dayLabel(n.work_date)}</strong> <span className={`pill ${STATE[n.state].cls}`}>{STATE[n.state].label}</span>
                      <br /><span className="small muted">Shift starts {timeLabel(n.shift_start)}, timed in {timeLabel(n.time_in)} ({n.late_minutes} minutes late){n.branch ? ` · ${n.branch}` : ""}{n.ir_id ? " · in an IR" : ""}</span></span>
                    {n.explanation && <p className="small" style={{ margin: 0 }}>Explanation: {n.explanation}</p>}
                    <NteProofs urls={(n.proof_paths ?? []).map((p) => proofs.get(p)).filter((u): u is string => !!u)} />
                    {n.review === "REJECTED" && <p className="small" style={{ margin: 0, color: "var(--bad)" }}><strong>Reason rejected</strong> · counts toward an IR{n.review_note ? ` · ${n.review_note}` : ""}</p>}
                    {n.review === "ACCEPTED" && n.review_note && <p className="small muted" style={{ margin: 0 }}>Note: {n.review_note}</p>}
                    {(n.state === "EXPLAINED" || n.state === "ACCEPTED") && !n.ir_id && <ReviewNteForm id={n.id} current={n.review ?? null} />}
                    {n.state === "OPEN" && !n.ir_id && <NteDeadline n={n} />}
                    {n.state === "OPEN" && !n.ir_id && <PingNteButton id={n.id} name={first} count={pings.get(n.id)?.ping_count} last={pings.get(n.id)?.last_ping_at} />}
                    {n.state === "VOID" && <p className="small muted" style={{ margin: 0 }}>Doesn&apos;t count: {n.void_reason}</p>}
                    {fixes.get(n.id) && <p className="small muted" style={{ margin: 0 }}>{fixes.get(n.id)}</p>}
                    {canFix && (() => {
                      const p = punchOf(n.id), g = n.state !== "VOID" ? photoGap(n.id, n.work_date) : null, url = p?.photo_path ? inPhotos.get(p.photo_path) : undefined;
                      return (url || g) ? (
                        <div className="nte-photo-time">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {url && <a href={url} target="_blank" rel="noreferrer" className="nte-proof-thumb done"><img src={url} alt="Time-in photo" /></a>}
                          <span className="small">{url && <><strong>Time-in photo</strong><br /></>}
                            {g ? <><span className="late">Photo taken {clockText(g.taken)}</span>, received by the app {clockText(p!.punched_at)} ({g.gap} min later). The upload was probably delayed.</> : p ? <>Taken and received at {clockText(p.punched_at)}.</> : null}</span>
                        </div>
                      ) : null;
                    })()}
                    {canFix && n.state !== "VOID" && (() => {
                      const g = photoGap(n.id, n.work_date);
                      return <CorrectTimeInForm employee={n.employee_id} date={n.work_date} current={timeLabel(n.time_in)}
                        suggest={g ? { time: hm(g.taken), label: clockText(g.taken), reason: `Time-in photo taken at ${clockText(g.taken)}; the upload was delayed until ${clockText(punchOf(n.id)!.punched_at)}.` } : undefined} />;
                    })()}
                  </div>
                  {n.state !== "VOID" && !n.ir_id && <VoidNteForm id={n.id} />}
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </>
  );
}
