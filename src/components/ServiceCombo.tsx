"use client";
import { useId, useMemo, useRef, useState } from "react";

/**
 * Type-to-search service field with an in-app suggestion list (CHRIS Dec 3: the browser's own dark datalist popup looked bad on PC).
 * Free text still works; picking a suggestion fills the field. Keyboard: ↑ ↓ to move, Enter to pick, Esc to close.
 */
export function ServiceCombo({ name, services, onPick, placeholder, required, maxLength }: {
  name: string; services: { name: string; price: number | null }[]; onPick?: (v: string) => void;
  placeholder?: string; required?: boolean; maxLength?: number;
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const q = text.trim().toLowerCase();
  const hits = useMemo(() => {
    if (!q) return services.slice(0, 40);
    const starts = services.filter((s) => s.name.toLowerCase().startsWith(q));
    const has = services.filter((s) => !s.name.toLowerCase().startsWith(q) && s.name.toLowerCase().includes(q));
    return [...starts, ...has].slice(0, 40);
  }, [q, services]);
  const choose = (v: string) => { setText(v); setOpen(false); onPick?.(v); };
  const move = (d: number) => {
    const n = Math.max(0, Math.min(hits.length - 1, active + d));
    setActive(n);
    listRef.current?.children[n]?.scrollIntoView({ block: "nearest" });
  };
  const exact = hits.length === 1 && hits[0].name.toLowerCase() === q;
  return (
    <div className="combo">
      <input name={name} value={text} required={required} maxLength={maxLength} placeholder={placeholder} autoComplete="off"
        role="combobox" aria-expanded={open && hits.length > 0} aria-controls={listId} aria-autocomplete="list"
        onChange={(e) => { setText(e.target.value); setOpen(true); setActive(0); onPick?.(e.target.value); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); if (!open) setOpen(true); else move(1); }
          else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
          else if (e.key === "Enter" && open && hits[active] && !exact) { e.preventDefault(); choose(hits[active].name); }
          else if (e.key === "Escape") setOpen(false);
        }} />
      {open && hits.length > 0 && !exact && (
        <ul className="combo-list" role="listbox" id={listId} ref={listRef}>
          {hits.map((s, i) => (
            <li key={s.name} role="option" aria-selected={i === active} className={i === active ? "on" : undefined}
              onMouseDown={(e) => { e.preventDefault(); choose(s.name); }} onMouseEnter={() => setActive(i)}>
              <span className="combo-name">{s.name}</span>
              {s.price != null && <span className="combo-price">₱{(s.price / 100).toLocaleString("en-PH")}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
