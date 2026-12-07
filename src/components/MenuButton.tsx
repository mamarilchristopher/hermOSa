"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { IconList } from "@/components/Icons";

/**
 * v1.10.0 (CHRIS Dec 7): the Founder page hides the side menu (and the phone bars) to give the screen to the numbers.
 * v1.11.0 (CHRIS Dec 7): owners get the same on every page (TopBar's owner bar). This button opens the usual menu over
 * the page; tapping outside it, pressing Esc or opening another page closes it.
 */
export function MenuButton() {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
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
