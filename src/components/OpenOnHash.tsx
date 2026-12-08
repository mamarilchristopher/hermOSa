"use client";

import { useEffect } from "react";

// UX-01 (Nov 30): a link to "#entry-…" can point inside a folded day (a closed <details>). Open every folded
// parent first, then scroll to the entry, so jumping to a duplicate or a main sale still lands on it.
export default function OpenOnHash() {
  useEffect(() => {
    const go = () => {
      // v1.13.0: a link with ?entry=<id> and no "#" (notifications can't carry one, e.g. a backjob tag) lands on it too.
      const fromParam = !location.hash && new URLSearchParams(location.search).get("entry");
      const id = fromParam ? `entry-${fromParam}` : decodeURIComponent(location.hash.slice(1));
      if (!id) return;
      const el = document.getElementById(id);
      if (!el) return;
      let p: HTMLElement | null = el.parentElement;
      let opened = false;
      while (p) {
        if (p instanceof HTMLDetailsElement && !p.open) { p.open = true; opened = true; }
        p = p.parentElement;
      }
      if (opened || fromParam) el.scrollIntoView({ block: "start" });
    };
    go();
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href^='#']");
      if (a) setTimeout(go, 0);
    };
    window.addEventListener("hashchange", go);
    document.addEventListener("click", onClick);
    return () => { window.removeEventListener("hashchange", go); document.removeEventListener("click", onClick); };
  }, []);
  return null;
}
