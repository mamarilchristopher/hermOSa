// v1.16.0 (update-0128, CHRIS Dec 11 2026): ad spend comes only from live Windsor data. Owners and the GM see whether the
// feed is live and when it last pulled; owners can Sync now, Rebuild from Windsor (Jan 2025 to today into a holding table),
// check the app's monthly totals against Windsor's, and Replace.
import { Fragment } from "react";
import { IconRepeat } from "@/components/Icons";

export type SyncRun = { id: string; kind: "SCHEDULED" | "MANUAL" | "REBUILD"; from: string; to: string; started_at: string; finished_at: string | null; ok: boolean | null; rows: number | null; note: string | null; replaced_at: string | null };
export type SyncStatus = { ok: boolean; live_from?: string | null; scheduled?: boolean; last_date?: string | null; loaded_at?: string | null; pending_rebuild?: string | null; runs?: SyncRun[] } | null;
export type Compare = { ok: boolean; run: string; from: string; to: string; finished_at: string | null; rows: number; months: { month: string; branch: string; old: number; new: number }[] } | null;

const when = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const day = (d: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(`${d}T00:00:00Z`));
const monthLabel = (m: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", year: "numeric" }).format(new Date(`${m.slice(0, 7)}-01T00:00:00Z`));
/** Pre-VAT centavos to pesos spent, VAT included (CHRIS: spent amounts always with VAT and a *). */
const vat = (cents: number) => `₱${Math.round((cents * 1.12) / 100).toLocaleString("en-US")}*`;
const vatDiff = (cents: number) => `${cents > 0 ? "+" : cents < 0 ? "−" : "±"}₱${Math.abs(Math.round((cents * 1.12) / 100)).toLocaleString("en-US")}*`;
const KIND: Record<SyncRun["kind"], string> = { SCHEDULED: "3-hourly pull", MANUAL: "Sync now", REBUILD: "Rebuild" };
const SHORT: Record<string, string> = { QC_MAIN: "QC Main", FAIRVIEW: "Fairview", STA_MARIA: "Sta. Maria", MARIKINA: "Marikina" };

export function WindsorPanel({ status, compare, keyReady, owner, period, ok, err, syncNow, rebuild, replace }: {
  status: SyncStatus; compare: Compare; keyReady: boolean; owner: boolean; period: string; ok?: string; err?: string;
  syncNow: (fd: FormData) => void | Promise<void>; rebuild: (fd: FormData) => void | Promise<void>; replace: (fd: FormData) => void | Promise<void>;
}) {
  const noSql = status === null;
  const live = !!status?.live_from;
  const runs = status?.runs ?? [];
  const last = runs.find((r) => r.kind !== "REBUILD") ?? runs[0];
  const lastGood = runs.find((r) => r.ok && r.kind !== "REBUILD");
  // Month totals for the check (all 4 branches).
  const months = new Map<string, { old: number; neu: number; parts: { branch: string; old: number; neu: number }[] }>();
  for (const m of compare?.months ?? []) {
    const t = months.get(m.month) ?? { old: 0, neu: 0, parts: [] };
    t.old += m.old; t.neu += m.new; t.parts.push({ branch: m.branch, old: m.old, neu: m.new });
    months.set(m.month, t);
  }
  const list = [...months.entries()];
  const same = list.filter(([, t]) => Math.abs(t.neu - t.old) < 100).length;
  const totOld = list.reduce((a, [, t]) => a + t.old, 0), totNew = list.reduce((a, [, t]) => a + t.neu, 0);
  return (
    <section className="card windsor" id="windsor">
      <div className="pulse-head">
        <span className="pulse-icon"><IconRepeat /></span>
        <div>
          <h2>Live ad spend from Windsor</h2>
          <p className="small muted">Every ad account, only ads on the 4 Hermosa pages (branch = page), hiring ads left out. Pulled every 3 hours.</p>
        </div>
      </div>
      {ok && <div className="notice ok">{ok}</div>}
      {err && <div className="notice error">{err}</div>}
      {noSql ? (
        <div className="notice info">The owner needs to run update-0128 in Supabase first.</div>
      ) : (
        <dl className="pulse-facts">
          <dt>Numbers</dt>
          <dd>{live
            ? <><span className="pill PUBLISHED">Live</span> from Windsor since {day(status!.live_from!)}. Monthly totals follow the feed and can&apos;t be typed.</>
            : <><span className="pill STAGED">Not yet</span> still the Nov 27 load plus typed months. Rebuild from Windsor, check, then Replace.</>}</dd>
          <dt>Schedule</dt>
          <dd>{status?.scheduled ? <>Every 3 hours · last 10 days (35 at 2:00 AM)</> : <span className="muted">Not scheduled in the database</span>}</dd>
          <dt>Last pull</dt>
          <dd>
            {!last ? <span className="muted">Never</span> : last.ok === null ? <>{when(last.started_at)} · {KIND[last.kind]} · running</> : (
              <>
                {when(last.finished_at ?? last.started_at)} · {KIND[last.kind]} ·{" "}
                {last.ok ? <span className="pulse-good">{(last.rows ?? 0).toLocaleString("en-US")} ad-days, {day(last.from)} to {day(last.to)}</span>
                  : <span className="pulse-bad">failed: {last.note ?? "no reason given"}</span>}
              </>
            )}
            {last && last.ok === false && lastGood && <div className="small muted">Last good pull: {when(lastGood.finished_at ?? lastGood.started_at)}</div>}
            {status?.last_date && <div className="small muted">Ad data up to {day(status.last_date)}</div>}
          </dd>
          <dt>Windsor key</dt>
          <dd>{keyReady ? <span className="pulse-good">Set</span> : <span className="pulse-bad">Missing: Cloudflare secret WINDSOR_API_KEY</span>}</dd>
        </dl>
      )}

      {owner && compare?.ok && list.length > 0 && (
        <div className="windsor-check">
          <h3>Check before replacing <small>with 12% VAT</small></h3>
          <p className="small muted">
            Windsor, {day(compare.from)} to {day(compare.to)}: {compare.rows.toLocaleString("en-US")} ad-days. {same} of {list.length} months match the app.
            Total: app {vat(totOld)} · Windsor {vat(totNew)}.
          </p>
          <div className="table-scroll">
            <table className="ads-table windsor-table">
              <thead><tr><th>Month</th><th>App now</th><th>Windsor</th><th>Difference</th></tr></thead>
              <tbody>
                {list.map(([m, t]) => {
                  const d = t.neu - t.old, off = Math.abs(d) >= 100;
                  return (
                    <Fragment key={m}>
                      <tr className={off ? "off" : ""}>
                        <td>{monthLabel(m)}</td>
                        <td>{vat(t.old)}</td>
                        <td>{vat(t.neu)}</td>
                        <td>{off ? <b>{vatDiff(d)}</b> : <span className="muted">same</span>}</td>
                      </tr>
                      {off && (
                        <tr className="off parts">
                          <td colSpan={4} className="small muted">{t.parts.filter((p) => Math.abs(p.neu - p.old) >= 100).map((p) => `${SHORT[p.branch] ?? p.branch} ${vatDiff(p.neu - p.old)}`).join(" · ")}</td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <form action={replace} className="pulse-sync">
            <input type="hidden" name="period" value={period} />
            <input type="hidden" name="run" value={compare.run} />
            <button type="submit">Replace with Windsor&apos;s numbers</button>
            <span className="small muted">Keeps a backup of today&apos;s numbers. From then on the monthly totals follow Windsor and typing is off.</span>
          </form>
        </div>
      )}

      {owner && !noSql && (
        <div className="windsor-actions">
          {live && (
            <form action={syncNow}>
              <input type="hidden" name="period" value={period} />
              <button type="submit" className="secondary" disabled={!keyReady}>Sync now</button>
            </form>
          )}
          <form action={rebuild}>
            <input type="hidden" name="period" value={period} />
            <button type="submit" className={live || compare?.ok ? "secondary" : ""} disabled={!keyReady}>Rebuild from Windsor</button>
          </form>
          <span className="small muted">{!keyReady ? "Waiting for the Windsor key in Cloudflare." : live ? "Sync now pulls the last 10 days. Rebuild re-pulls Jan 2025 to today for a new check." : "Pulls Jan 2025 to today (about a minute). Nothing changes until you press Replace."}</span>
        </div>
      )}
    </section>
  );
}
