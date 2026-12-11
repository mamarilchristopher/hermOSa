"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { IconPackage, IconSearch } from "@/components/Icons";

/** v1.17.0 (CHRIS Dec 11): "I need a filter by service option here. I want to isolate sales data of some services."
 *  Pick one or more services; the month total, entry count and every day follow the pick. */
export type SvcOpt = { id: string; name: string; count: number; approved: number };

const peso = (c: number) => `₱${Math.round(c / 100).toLocaleString("en-US")}`;

export function ServiceFilter({ options, selected, base }: { options: SvcOpt[]; selected: string[]; base: string }) {
  const router = useRouter();
  const ref = useRef<HTMLDetailsElement>(null);
  const [pick, setPick] = useState<Set<string>>(new Set(selected));
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? options.filter((o) => o.name.toLowerCase().includes(t)) : options;
  }, [q, options]);
  const names = options.filter((o) => selected.includes(o.id)).map((o) => o.name);
  const label = selected.length === 0 ? "All services" : selected.length === 1 ? names[0] ?? "1 service" : `${selected.length} services`;
  const go = (ids: string[]) => {
    ref.current?.removeAttribute("open");
    router.push(ids.length ? `${base}${base.includes("?") ? "&" : "?"}s=${ids.join(",")}` : base);
  };
  const toggle = (id: string) => setPick((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <details ref={ref} className="sl-svc-filter">
      <summary className={selected.length ? "on" : ""}><IconPackage size={16} /> <span>{label}</span></summary>
      <div className="sl-svc-panel card">
        <label className="sl-svc-search"><IconSearch size={16} />
          <input type="search" placeholder="Search a service, e.g. Hiko" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search services" />
        </label>
        <div className="sl-svc-quick small">
          <button type="button" className="link" onClick={() => setPick((p) => new Set([...p, ...shown.map((o) => o.id)]))}>Tick {q.trim() ? "all shown" : "all"}</button>
          <button type="button" className="link" onClick={() => setPick(new Set())}>Clear</button>
          <span className="muted">{pick.size} picked</span>
        </div>
        <ul className="sl-svc-list">
          {shown.length === 0 && <li className="muted small">No service matches.</li>}
          {shown.map((o) => (
            <li key={o.id}>
              <label>
                <input type="checkbox" checked={pick.has(o.id)} onChange={() => toggle(o.id)} />
                <span className="sl-svc-name">{o.name}</span>
                <span className="small muted sl-svc-stat">{o.count} · {peso(o.approved)}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="sl-svc-actions">
          <button type="button" onClick={() => go([...pick])}>Show {pick.size === 0 ? "all services" : pick.size === 1 ? "this service" : `${pick.size} services`}</button>
          <button type="button" className="secondary" onClick={() => { setPick(new Set(selected)); setQ(""); ref.current?.removeAttribute("open"); }}>Cancel</button>
        </div>
      </div>
    </details>
  );
}
