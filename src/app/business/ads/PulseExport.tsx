// v1.15.0 (update-0127, CHRIS Dec 10 2026): owners see the Eustaril Pulse Sheet export, when it last ran, and can Sync now.
import { IconChartBar } from "@/components/Icons";
import { sheetUrl, type ExportConfig } from "@/lib/revenueExport";

export type PulseRun = { kind: "NIGHTLY" | "MANUAL"; through: string; started_at: string; finished_at: string | null; ok: boolean | null; rows: number | null; note: string | null };
export type PulseStatus = { ok: boolean; scheduled?: boolean; runs?: PulseRun[] } | null;

const when = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const day = (d: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(`${d}T00:00:00Z`));

export function PulseExport({ cfg, status, period, ok, err, action }: {
  cfg: ExportConfig; status: PulseStatus; period: string; ok?: string; err?: string; action: (fd: FormData) => void | Promise<void>;
}) {
  const noSql = status === null;
  const runs = status?.runs ?? [];
  const last = runs[0];
  const lastGood = runs.find((r) => r.ok);
  return (
    <section className="card pulse-export" id="pulse">
      <div className="pulse-head">
        <span className="pulse-icon"><IconChartBar /></span>
        <div>
          <h2>Eustaril Pulse export</h2>
          <p className="small muted">Sales per day and branch in a Google Sheet, for ROAS in your ad dashboard. Dates, branches and pesos only: no client or staff details.</p>
        </div>
      </div>
      {ok && <div className="notice ok">{ok}</div>}
      {err && <div className="notice error">{err}</div>}
      {noSql ? (
        <div className="notice info">The owner needs to run update-0127 in Supabase first.</div>
      ) : (
        <dl className="pulse-facts">
          <dt>Sheet</dt>
          <dd>{cfg.sheetId ? <a href={sheetUrl(cfg.sheetId)} target="_blank" rel="noreferrer">Open the Sheet</a> : <span className="muted">Not set yet</span>}
            {" "}<span className="muted small">tab {cfg.tab}</span></dd>
          <dt>Nightly</dt>
          <dd>{status?.scheduled ? <><span className="pill PUBLISHED">On</span> every night at 2:00 AM, up to the day before</> : <><span className="pill STAGED">Off</span> <span className="small muted">not scheduled in the database</span></>}</dd>
          <dt>Last update</dt>
          <dd>
            {!last ? <span className="muted">Never</span> : last.ok === null ? <>{when(last.started_at)} · {last.kind === "NIGHTLY" ? "nightly" : "Sync now"} · still running</> : (
              <>
                {when(last.finished_at ?? last.started_at)} · {last.kind === "NIGHTLY" ? "nightly" : "Sync now"} ·{" "}
                {last.ok ? <span className="pulse-good">{(last.rows ?? 0).toLocaleString("en-US")} rows, up to {day(last.through)}</span> : <span className="pulse-bad">failed: {last.note ?? "no reason given"}</span>}
              </>
            )}
            {last && !last.ok && lastGood && <div className="small muted">Last good update: {when(lastGood.finished_at ?? lastGood.started_at)}, up to {day(lastGood.through)}</div>}
          </dd>
          <dt>Writes as</dt>
          <dd>{cfg.serviceEmail ? <code className="pulse-email">{cfg.serviceEmail}</code> : <span className="muted">Not set yet</span>}
            {cfg.serviceEmail && <div className="small muted">Share the Sheet with this address as Editor.</div>}</dd>
        </dl>
      )}
      <form action={action} className="pulse-sync">
        <input type="hidden" name="period" value={period} />
        <button type="submit" disabled={noSql || !cfg.ready}>Sync now</button>
        <span className="small muted">{!cfg.ready ? `Waiting for setup: Cloudflare secret ${cfg.missing.join(" and ")}.` : "Rebuilds the whole tab with sales up to today. Takes a few seconds."}</span>
      </form>
    </section>
  );
}
