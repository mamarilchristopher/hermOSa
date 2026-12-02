"use client";
// The All entries list keeps itself current: it reloads its data every minute while the page is on screen, and at once
// when the phone or tab comes back. The page stays visible while it reloads (no blank screen, no full-page loader).
import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { IconRepeat } from "@/components/Icons";

export function LiveRefresh({ asOf }: { asOf: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const last = useRef(Date.now());
  useEffect(() => { last.current = Date.now(); }, [asOf]);
  useEffect(() => {
    const go = () => { last.current = Date.now(); start(() => router.refresh()); };
    const tick = setInterval(() => { if (document.visibilityState === "visible" && Date.now() - last.current >= 60000) go(); }, 15000);
    const wake = () => { if (document.visibilityState === "visible" && Date.now() - last.current >= 30000) go(); };
    document.addEventListener("visibilitychange", wake);
    return () => { clearInterval(tick); document.removeEventListener("visibilitychange", wake); };
  }, [router]);
  return (
    <div className="xl-asof">
      <span className={`live-dot ${pending ? "" : "on"}`}>{pending ? "Updating…" : "Live"}</span>
      <span className="small">As of {asOf.includes(", ") ? <><span className="xl-asof-d">{asOf.slice(0, asOf.lastIndexOf(", ") + 2)}</span>{asOf.slice(asOf.lastIndexOf(", ") + 2)}</> : asOf}</span>
      <button type="button" className="secondary small" disabled={pending} onClick={() => { last.current = Date.now(); start(() => router.refresh()); }}>
        <IconRepeat className="ic-lead" />Refresh
      </button>
    </div>
  );
}
