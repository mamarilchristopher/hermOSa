import { parseChangelog, releasesText, releaseText, type Release } from "@/lib/changelog";
import { V1_LABEL } from "@/lib/v1";
import { PreV1Tag } from "@/components/PreV1";
import { VERSION as APP_VERSION } from "@/lib/version";
import { CopyButton } from "./CopyButton";

/** The list itself (also used by the design preview). */
export function UpdatesList() {
  const releases = parseChangelog(process.env.HERMOSA_CHANGELOG ?? "");
  // v1.0.0 (CHRIS Dec 2): v1 updates first; everything before launch under its own "Before v1" heading.
  const byDay = (rs: typeof releases) => {
    const out: { date: string; list: typeof releases }[] = [];
    for (const r of rs) {
      const d = out.find((x) => x.date === r.date);
      if (d) d.list.push(r); else out.push({ date: r.date, list: [r] });
    }
    return out;
  };
  const isV0 = (r: (typeof releases)[number]) => r.version.startsWith("0.");
  const days = byDay(releases.filter((r) => !isV0(r)));
  const preDays = byDay(releases.filter(isV0));
  const latest = days[0] ?? preDays[0];
  return (
      <main className="updates-page">
        <div className="card updates-head">
          <div>
            <h1>Hermosa OS updates</h1>
            <p className="muted small">Now on v{APP_VERSION}. Official v1 data starts {V1_LABEL}. Every update put live, newest first. Copy a version or a whole day to paste into the management chat.</p>
          </div>
          {latest && (
            <div className="updates-actions">
              <CopyButton text={releasesText(`HERMOSA OS UPDATES, ${latest.date}`, latest.list)} label="Copy latest day" className="" />
              <CopyButton text={releasesText("HERMOSA OS UPDATES (newest first)", releases)} label="Copy everything" />
            </div>
          )}
        </div>
        {releases.length === 0 && <p className="muted">The version log isn&apos;t in this build.</p>}
        {days.map((d) => <Day key={d.date} d={d} />)}
        {preDays.length > 0 && (
          <div className="updates-era">
            <h2>Before v1 <PreV1Tag /></h2>
            <p className="muted small">Builds put live while the app was being set up (v0.x). Data from before {V1_LABEL} is still correct, but it is not v1 data.</p>
          </div>
        )}
        {preDays.map((d) => <Day key={`pre-${d.date}`} d={d} />)}
      </main>
  );
}

function Day({ d }: { d: { date: string; list: Release[] } }) {
  return (
    <section className="updates-day">
      <h2>{d.date} <span className="small muted">{d.list.length} {d.list.length === 1 ? "update" : "updates"}</span></h2>
      {d.list.map((r) => (
        <article key={r.version} className="card updates-ver">
          <div className="updates-ver-top">
            <strong>v{r.version}</strong>
            {r.version === APP_VERSION && <span className="pill PUBLISHED">Current</span>}
            <CopyButton text={releaseText(r)} />
          </div>
          <ul>{r.items.map((i, k) => <li key={k}>{i}</li>)}</ul>
        </article>
      ))}
    </section>
  );
}
