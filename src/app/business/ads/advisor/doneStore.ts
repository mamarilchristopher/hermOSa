"use client";
import { useEffect, useState } from "react";

/** Done ticks on the Ad advisor's move cards, kept on this device (adv-done:<id>). Cards and the count listen for changes. */
const KEY = (id: string) => `adv-done:${id}`;
const EVT = "adv-done-change";

export function readDone(id: string) {
  try { return localStorage.getItem(KEY(id)) === "1"; } catch { return false; }
}
export function setDone(id: string, on: boolean) {
  try { if (on) localStorage.setItem(KEY(id), "1"); else localStorage.removeItem(KEY(id)); } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent(EVT, { detail: id }));
}
/** The ticks for a list of ids, kept up to date. Null until read (so the server render and the first paint match). */
export function useDone(ids: string[]): Set<string> | null {
  const key = ids.join("|");
  const [done, setState] = useState<Set<string> | null>(null);
  useEffect(() => {
    const list = key ? key.split("|") : [];
    const read = () => setState(new Set(list.filter(readDone)));
    read();
    window.addEventListener(EVT, read);
    window.addEventListener("storage", read);
    return () => { window.removeEventListener(EVT, read); window.removeEventListener("storage", read); };
  }, [key]);
  return done;
}
