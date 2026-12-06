import Link from "next/link";
import type { BranchCount } from "../../lib/arrivals";
import { IconCheckCircle, IconWarning } from "../../components/Icons";

const NONE: BranchCount = { clients: 0, services: 0, arrived: 0, notLogged: 0, unlogged: [] };
const shortName = (n: string) => n.replace(/ \(.*\)$/, "");

/** CHRIS Nov 28 (v0.106.5): under the sales figures, a check of bookings marked Arrived vs the Service log.
 *  v1.6.1 (CHRIS Dec 6, "can't extract insights quickly"): one headline, then branches worst-first as one line each
 *  (logged-of-arrived bar + status); the missing names open with a tap. v1.6.2: the day it covers is named on top. */
export function ArrivalCheck({ rows, date, when }: { rows: { id: string; name: string; code?: string; c: BranchCount }[]; date: string; when: string }) {
  const all = rows.reduce((a, r) => ({ ...a, clients: a.clients + r.c.clients, arrived: a.arrived + r.c.arrived, notLogged: a.notLogged + r.c.notLogged }), NONE);
  const sorted = [...rows].sort((x, y) => y.c.notLogged - x.c.notLogged || y.c.arrived - x.c.arrived);
  const missing = all.notLogged;
  const head = missing > 0 ? `${missing} arrived ${missing === 1 ? "client isn't" : "clients aren't"} in the Service log yet`
    : all.arrived > 0 ? `All ${all.arrived} arrived clients are in the Service log` : "No bookings marked Arrived yet";
  return (
    <div className="arr-check">
      <div className={`arr-head ${missing > 0 ? "bad" : all.arrived > 0 ? "ok" : ""}`}>
        {missing > 0 ? <IconWarning className="arr-ic" /> : <IconCheckCircle className="arr-ic" />}
        <div>
          <span className="arr-when">{when}: bookings marked Arrived</span>
          <strong>{head}</strong>
          <span className="small muted">{all.arrived - missing} of {all.arrived} arrivals logged · {all.clients} clients served in all, walk-ins included</span>
        </div>
      </div>
      <ul className="arr-list">
        {sorted.map(({ id, name, code, c }) => {
          const logged = c.arrived - c.notLogged;
          const line = (<>
            <span className="arr-name">{shortName(name)}</span>
            <span className={`arr-bar${c.arrived ? "" : " none"}`} aria-hidden><i style={{ width: c.arrived ? `${(logged / c.arrived) * 100}%` : 0 }} /></span>
            <span className="arr-of">{logged}/{c.arrived}</span>
            <span className="arr-status">{c.notLogged > 0 ? <span className="arr-bad">{c.notLogged} not logged</span> : c.arrived > 0 ? <span className="arr-ok">All logged</span> : <span className="muted">No arrivals</span>}</span>
          </>);
          return (
            <li key={id}>
              {c.unlogged.length > 0 ? (
                <details>
                  <summary className="arr-row" title="Show who isn't logged">{line}<span className="arr-chev" aria-hidden /></summary>
                  <div className="arr-names">
                    {c.unlogged.map((n, i) => <span key={i} className="arr-chip">{n}</span>)}
                    {code && <Link href={`/bookings?d=${date}&b=${code}`}>Open {shortName(name)} bookings ›</Link>}
                  </div>
                </details>
              ) : <div className="arr-row">{line}<span className="arr-chev off" aria-hidden /></div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
