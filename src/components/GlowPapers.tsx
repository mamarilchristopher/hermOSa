/**
 * Glow Up Year papers (v1.18.0): the client's schedule guide, the clinic copy, the session card and the safety checklist,
 * as A4 / A5 sheets that print as they look. With a client they are filled in (name, dates, sessions done); without one
 * they are blank templates to fill in by hand. Same look as the printed A4 posters (CHRIS Dec 11).
 */
import { GENERAL_CHECKS, treatmentChecks } from "@/lib/glowSafety";
import { cardGroups, inclusions, type GlowPartLike, type GlowRow } from "@/lib/glowUp";

export type PaperClient = { name: string; contact: string | null; branch: string; start: string; ends: string };
export type PaperModel = {
  letter: string; track: string; tier: string; price: number; parts: GlowPartLike[]; rows: GlowRow[];
  client: PaperClient | null; done?: Record<string, string[]>;
};

const day = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "");
const short = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" }) : "");
const peso = (c: number) => `₱${Math.round(c / 100).toLocaleString("en-PH")}`;
const BRANCHES = "QC Main · Fairview · Sta. Maria, Bulacan · Marikina";

function Field({ label, value }: { label: string; value?: string | null }) {
  return <div className="gy-field"><span>{label}</span><b>{value ?? ""}</b></div>;
}

/** Client schedule guide (kind "guide") or the clinic's copy (kind "clinic"). Long plans continue on a second page. */
export function ScheduleSheets({ m, kind }: { m: PaperModel; kind: "guide" | "clinic" }) {
  const per = 38;
  const pages: GlowRow[][] = [];
  for (let i = 0; i < Math.max(1, m.rows.length); i += per) pages.push(m.rows.slice(i, i + per));
  const sessions = m.parts.reduce((s, p) => s + p.sessions, 0);
  const undated = m.parts.filter((p) => !Array.isArray(p.weeks) || p.weeks.length === 0);
  const c = m.client;
  return (
    <>
      {pages.map((rows, pi) => {
        const rh = Math.max(4.6, Math.min(7.2, 196 / Math.max(rows.length, 1)));
        let last = 0;
        return (
          <section key={pi} className="gy-sheet gy-a4 gy-brand" style={{ ["--rh" as string]: `${rh.toFixed(2)}mm` }}>
            <div className="gy-bar" />
            <div className="gy-hd">
              <div>
                <div className="gy-ey">{kind === "clinic" ? "Clinic copy · " : ""}Plan {m.letter} · {m.tier} · {peso(m.price)} · paid in full{pages.length > 1 ? ` · page ${pi + 1} of ${pages.length}` : ""}</div>
                <h1>{kind === "clinic" ? <>Glow Up Year <i>record</i></> : <>Your <i>Glow Up</i> Year schedule</>}</h1>
                <div className="gy-sub">{m.track}: {m.rows.length} visits, {sessions} sessions over 12 months</div>
              </div>
              <img className="gy-logo" src="/hermosa-logo-transparent.png" alt="Hermosa Aesthetics" />
            </div>
            <div className="gy-fields">
              <Field label="Client name" value={c?.name} />
              <Field label={kind === "clinic" ? "Mobile" : "Branch"} value={kind === "clinic" ? c?.contact : c?.branch} />
              <Field label="First session" value={day(c?.start)} />
              <Field label="Valid until" value={day(c?.ends)} />
              {kind === "clinic" && <><Field label="Branch" value={c?.branch} /><Field label="OR / receipt no." /><Field label="Safety checklist done (date)" /><Field label="Staff in charge" /></>}
            </div>
            <table className="gy-table">
              <thead>
                <tr>
                  <th style={{ width: "7mm" }}>#</th><th style={{ width: "11mm" }}>Month</th><th style={{ width: "10mm" }}>Week</th><th>Treatment</th>
                  <th style={{ width: "21mm" }}>{c ? "Planned date" : "Date"}</th><th style={{ width: kind === "clinic" ? "20mm" : "24mm" }}>Booked date</th>
                  {kind === "clinic" ? <><th style={{ width: "20mm" }}>Done (date)</th><th style={{ width: "20mm" }}>CMA sign</th></> : <th style={{ width: "20mm" }}>Done ✓</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const first = r.month !== last;
                  last = r.month;
                  return (
                    <tr key={r.no} className={first ? "gy-m1" : ""}>
                      <td className="gy-n">{r.no}</td><td className="gy-c">{first ? r.month : ""}</td><td className="gy-c">{r.week}</td>
                      <td>{r.items.join(" + ")}</td><td className="gy-c">{short(r.date)}</td><td />
                      {kind === "clinic" ? <><td className="gy-c">{short(r.doneOn)}</td><td /></> : <td className="gy-c">{r.doneOn ? "✓" : ""}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {pi === pages.length - 1 && (
              <div className="gy-ft">
                {undated.length > 0 && <p><b>Any time in the year:</b> {undated.map((p) => p.name).join(", ")} (tell us when you want it).</p>}
                <p>{c ? "Planned dates follow the safe spacing between treatments. " : "Write the dates after the FREE consultation. "}
                  Weeks count from the first session; a visit can move a few days, but never closer than the safe interval for that treatment.
                  Paid in full; non-refundable. Valid 12 months from the first session.</p>
                <p>{BRANCHES}</p>
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}

/** Session card: A5 front (client, perks, what's included) and back (one box per session, dated and signed). */
export function CardSheets({ m }: { m: PaperModel }) {
  const groups = cardGroups(m.parts);
  const total = m.parts.reduce((s, p) => s + p.sessions, 0);
  // Backs: small groups share a line of 10 boxes; a new A5 page when the lines no longer fit at the smallest box size.
  type Line = { groups: typeof groups; boxRows: number };
  const lines: Line[] = [];
  for (const g of groups) {
    const n = g.boxes.length;
    const fit = n < 10 ? lines.find((l) => l.boxRows === 1 && l.groups.reduce((s, x) => s + x.boxes.length, 0) + n <= 10) : undefined;
    if (fit) fit.groups.push(g);
    else lines.push({ groups: [g], boxRows: Math.ceil(n / 10) });
  }
  const H = 121, HEAD = 8, MINBOX = 8.5;
  const backs: Line[][] = [[]];
  let h = 0;
  for (const l of lines) {
    const need = HEAD + l.boxRows * (MINBOX + 1.3);
    if (h + need > H && backs[backs.length - 1].length) { backs.push([]); h = 0; }
    backs[backs.length - 1].push(l); h += need;
  }
  const c = m.client;
  // Dates done, by group box: Barbie rounds take the doses in order (R1·D1, R1·D2, ...).
  const doneFor = (ids: string[], i: number) => {
    if (!m.done) return null;
    if (ids.length > 1) { const r = Math.floor(i / 3), d = i % 3; return m.done[ids[d] ?? ""]?.[r] ?? null; }
    return m.done[ids[0]]?.[i] ?? null;
  };
  return (
    <>
      <section className="gy-sheet gy-a5 gy-brand">
        <div className="gy-bar" /><div className="gy-bar gy-bottom" />
        <div className="gy-hd">
          <div>
            <div className="gy-ey">Session card · Plan {m.letter} · {m.tier}</div>
            <h1 style={{ marginTop: "2mm" }}>Your <i>Glow Up</i> Year</h1>
            <div className="gy-sub" style={{ fontSize: "10pt" }}>{m.track} · {peso(m.price)} · paid in full</div>
          </div>
          <img className="gy-logo" src="/hermosa-logo-transparent.png" alt="Hermosa Aesthetics" />
        </div>
        <div className="gy-fields gy-two">
          <Field label="Client name" value={c?.name} /><Field label="Mobile" value={c?.contact} />
          <Field label="Branch" value={c?.branch} /><Field label="OR / receipt no." />
          <Field label="First session" value={day(c?.start)} /><Field label="Valid until" value={day(c?.ends)} />
        </div>
        <div className="gy-perk">
          <b>Bring a friend</b>Free Signature Facial for every friend who visits and spends ₱8,000+
          <div className="gy-slots">{[1, 2, 3, 4].map((i) => <span key={i}>Friend / date</span>)}</div>
        </div>
        <div className="gy-includes"><b>YOUR PLAN INCLUDES</b><br />{inclusions(m.parts).join(" · ")}</div>
        <div className="gy-note">Bring this card to every visit. The attending staff writes the date and signs one box per session. {total} sessions, valid 12 months from your first session. Not transferable; non-refundable. {BRANCHES}</div>
      </section>
      {backs.map((ls, bi) => {
        const nrows = ls.reduce((s, l) => s + l.boxRows, 0);
        const bh = Math.max(MINBOX, Math.min(14, (H - HEAD * ls.length) / Math.max(nrows, 1) - 1.3));
        return (
          <section key={bi} className="gy-sheet gy-a5 gy-brand">
            <div className="gy-bar" /><div className="gy-bar gy-bottom" />
            <div className="gy-back-hd"><div className="gy-ey">Session record · {m.track} · {m.tier}{backs.length > 1 ? ` · ${bi + 1} of ${backs.length}` : ""}</div><div className="gy-ey gy-muted">Client: {c?.name ?? "______________________"}</div></div>
            {ls.map((l, li) => (
              <div key={li} className="gy-line-row">
                {l.groups.map((g) => {
                  const [name, ...rest] = g.title.split(" · ");
                  const n = Math.min(10, g.boxes.length);
                  return (
                    <div key={g.title} className="gy-group" style={{ ["--n" as string]: n }}>
                      <div className="gy-gt">{name} <span>· {rest.join(" · ")}</span></div>
                      <div className="gy-boxes" style={{ ["--bh" as string]: `${bh.toFixed(1)}mm`, ["--cols" as string]: n }}>
                        {g.boxes.map((b, i) => { const d = doneFor(g.serviceIds, i); return <div key={b}><b>{b}</b>Date{d ? <em>{short(d)}</em> : <><br /><br /></>}Sign</div>; })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </section>
        );
      })}
    </>
  );
}

/** Safety checklist before purchase (plain black and white, 2 pages). With a plan, only that plan's treatment checks. */
export function ChecklistSheets({ m, name, all }: { m: PaperModel | null; name?: string | null; all?: boolean }) {
  const checks = treatmentChecks(all || !m ? null : m.parts);
  const box = <span className="gy-cb" />;
  return (
    <>
      <section className="gy-sheet gy-a4 gy-bw">
        <div className="gy-bw-hd">
          <div><h1>Glow Up Year: safety checklist before purchase</h1><div className="gy-small">Fill in with the client during the FREE consultation, BEFORE payment. Staff reads each item aloud.</div></div>
          <img className="gy-logo gy-gray" src="/hermosa-logo-transparent.png" alt="Hermosa Aesthetics" />
        </div>
        <div className="gy-fields gy-three">
          <Field label="Client name" value={name ?? m?.client?.name} /><Field label="Age / birthday" /><Field label="Date" />
          <Field label="Mobile" value={m?.client?.contact} /><Field label="Branch" value={m?.client?.branch} />
          <Field label="Plan + tier" value={m ? `Plan ${m.letter} · ${m.track} · ${m.tier} (${peso(m.price)})` : ""} />
        </div>
        <h2>1. General health</h2>
        <table className="gy-bw-table">
          <thead><tr><th>Does the client have or take any of these?</th><th className="gy-c9">Yes</th><th className="gy-c9">No</th><th style={{ width: "48mm" }}>If yes, details</th></tr></thead>
          <tbody>{GENERAL_CHECKS.map((t, i) => <tr key={t}><td>{i + 1}. {t}</td><td className="gy-c9">{box}</td><td className="gy-c9">{box}</td><td /></tr>)}</tbody>
        </table>
        <p className="gy-small"><b>Any YES above:</b> do not take payment yet. The doctor or senior CMA reviews it first and writes the decision on page 2.</p>
      </section>
      <section className="gy-sheet gy-a4 gy-bw">
        <div className="gy-bw-hd">
          <div><h1>2. Treatment checks{m && !all ? ` for Plan ${m.letter} · ${m.tier}` : ""}</h1><div className="gy-small">{m && !all ? "The checks for every treatment in this plan." : "Tick only the treatments in the plan the client is buying."} &quot;Review&quot; = the doctor decides before payment.</div></div>
          <img className="gy-logo gy-gray" src="/hermosa-logo-transparent.png" alt="Hermosa Aesthetics" />
        </div>
        <table className="gy-bw-table">
          <thead><tr><th style={{ width: "46mm" }}>Treatment</th><th>Check for (any of these = review first)</th><th className="gy-c9">Clear</th><th className="gy-c9">Review</th></tr></thead>
          <tbody>{checks.map((c) => <tr key={c.title}><td><b>{c.title}</b></td><td>{c.check}</td><td className="gy-c9">{box}</td><td className="gy-c9">{box}</td></tr>)}</tbody>
        </table>
        <h2>3. Decision</h2>
        <p>{box} Safe for the full plan &nbsp;&nbsp; {box} Safe with changes (write below) &nbsp;&nbsp; {box} Not suitable for this plan</p>
        <div className="gy-line" /><div className="gy-line" />
        <p className="gy-small">I confirm the answers above are true and complete. I will tell the clinic before each visit if anything changes (new medicine, pregnancy, allergy, procedure elsewhere).</p>
        <div className="gy-sign"><div>Client signature over printed name</div><div>Date</div><div>Reviewed by (doctor / senior CMA)</div><div>Staff who did the checklist</div></div>
      </section>
    </>
  );
}
