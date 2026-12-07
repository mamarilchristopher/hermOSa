"use client";
import { useEffect, useState } from "react";
import { IconList } from "@/components/Icons";

/**
 * v1.10.0 (CHRIS Dec 7): the Founder page hides the side menu (and the phone bars) to give the screen to the numbers.
 * This button opens the usual menu over the page; tapping outside it or pressing Esc closes it.
 */
export function MenuButton() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("fd-menu-open", open);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  useEffect(() => () => document.documentElement.classList.remove("fd-menu-open"), []);
  return (
    <>
      <button type="button" className="fd-menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}><IconList /><span>Menu</span></button>
      {open && <div className="fd-veil" aria-hidden onClick={() => setOpen(false)} />}
    </>
  );
}
