"use client";
// Service log › Scan waiver (v1.4.0, CHRIS Dec 5): "an option when logging sales to either manual log or just scan the page,
// get the details which are readable and auto fill those; for the unclear ones, leave it blank and ask for confirmation."
// Staff scan the signed pages (straightened and cleaned on the phone), the pages are attached as the entry's waiver, and the
// reader's answer fills the form. Nothing is saved until staff press Add as usual.
import { useRef, useState } from "react";
import { IconCheckCircle, IconInfo, IconPen, IconScan, IconWarning } from "@/components/Icons";
import { WaiverScanner } from "./WaiverScanner";
import type { Choice, WaiverFill } from "@/lib/waiverRead";

const READ_MAX = 1568; // the reader sees at most ~1.15 megapixels; bigger only costs upload time

/** A smaller JPEG copy for the reader (the full-size page is what's kept as the waiver photo). */
async function readerCopy(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    const s = Math.min(1, READ_MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((ok) => c.toBlob((b) => ok(b ?? file), "image/jpeg", 0.85));
  } catch { return file; } finally { URL.revokeObjectURL(url); }
}

const ERR: Record<string, string> = {
  NO_KEY: "Reading waivers isn't switched on yet (the owner needs to add the reader key). Fill in the form below; the pages are attached.",
  BAD_KEY: "The reader key isn't working. Fill in the form below; the pages are attached. Tell the owner.",
  BUSY: "The reader is busy. Wait a moment and tap Read again, or fill in the form below.",
  NOT_READ: "Couldn't read this waiver. Fill in the form below; the pages are attached.",
  FORBIDDEN: "Your session needs your PIN again. Reload the page, or fill in the form below.",
};

export function WaiverAutofill({ services, staff, addons, onPage, onFill, result }: {
  services: Choice[]; staff: Choice[]; addons: Choice[];
  /** Each scanned page, full size, to attach as a waiver page. */
  onPage: (f: File) => void;
  /** The reader's fill plan, applied by the form. */
  onFill: (fill: WaiverFill) => void;
  /** What the form made of the last fill (labels filled / to confirm / warnings), shown as the summary. */
  result: { filled: string[]; confirm: string[]; info: string[]; warnings: string[] } | null;
}) {
  const [mode, setMode] = useState<"choose" | "manual" | "scan" | "reading" | "done" | "error">("choose");
  const [pages, setPages] = useState<File[]>([]);
  const [err, setErr] = useState("");

  const read = async (list: File[]) => {
    if (!list.length) { setMode(pages.length ? "done" : "choose"); return; }
    setMode("reading"); setErr("");
    try {
      const body = new FormData();
      for (const f of list) body.append("page", await readerCopy(f), "page.jpg");
      body.append("services", JSON.stringify(services));
      body.append("staff", JSON.stringify(staff));
      body.append("addons", JSON.stringify(addons));
      const res = await fetch("/api/services/waiver-scan", { method: "POST", body });
      const j = (await res.json().catch(() => ({ ok: false, error: "FAILED" }))) as { ok: boolean; error?: string; fill?: WaiverFill };
      if (!j.ok || !j.fill) { setErr(ERR[j.error ?? ""] ?? "Couldn't read it (connection). Tap Read again, or fill in the form below."); setMode("error"); return; }
      if (j.fill.notWaiver) { setErr("That doesn't look like a Hermosa waiver, so nothing was filled. Check the pages, or fill in the form below."); setMode("error"); return; }
      onFill(j.fill);
      setMode("done");
    } catch { setErr("Couldn't read it (connection). Tap Read again, or fill in the form below."); setMode("error"); }
  };

  const scanned = useRef<File[]>([]);
  const startScan = () => { scanned.current = []; setMode("scan"); };
  return (
    <div className={`waiver-auto ${mode}`}>
      {mode === "choose" && (
        <>
          <span className="field-label">How do you want to log this?</span>
          <div className="waiver-auto-pick">
            <button type="button" onClick={startScan}><IconScan size={22} /><span><strong>Scan waiver</strong><span className="small">Fills in what it can read</span></span></button>
            <button type="button" className="secondary" onClick={() => setMode("manual")}><IconPen size={22} /><span><strong>Type it in</strong><span className="small">Fill in the form yourself</span></span></button>
          </div>
        </>
      )}
      {mode === "manual" && (
        <p className="small muted waiver-auto-line">Typing it in. <button type="button" className="link-button small" onClick={startScan}><IconScan />Scan the waiver instead</button></p>
      )}
      {mode === "reading" && (
        <p className="waiver-auto-line reading" aria-live="polite"><span className="dot-pulse" aria-hidden />Reading the waiver… the pages are being attached. You can check the form while it reads.</p>
      )}
      {mode === "error" && (
        <div className="notice warn small waiver-auto-line">
          <span>{err}</span>
          <span className="fill-row">
            <button type="button" className="small" onClick={() => void read(pages)}>Read again</button>
            <button type="button" className="secondary small" onClick={startScan}>Scan again</button>
          </span>
        </div>
      )}
      {mode === "done" && result && (
        <div className="waiver-auto-sum">
          {result.filled.length > 0 && <p className="small ok"><IconCheckCircle /><span>Filled from the waiver: <strong>{result.filled.join(", ")}</strong>. Check them against the paper.</span></p>}
          {result.confirm.length > 0 && <p className="small ask"><IconWarning /><span>Couldn&apos;t read clearly, left for you to confirm: <strong>{result.confirm.join(", ")}</strong> (marked in gold below).</span></p>}
          {result.filled.length === 0 && result.confirm.length === 0 && <p className="small muted"><span>Nothing on the waiver matched the form. Fill it in below; the pages are attached.</span></p>}
          {result.info.map((w) => <p key={w} className="small info"><IconInfo /><span>{w}</span></p>)}
          {result.warnings.map((w) => <p key={w} className="small warn"><IconWarning /><span>{w}</span></p>)}
          <button type="button" className="link-button small" onClick={startScan}><IconScan />Scan again</button>
        </div>
      )}
      {mode === "scan" && (
        <WaiverScanner have={0} max={3}
          onPage={(f) => { scanned.current.push(f); onPage(f); }}
          onPlain={(f) => { scanned.current.push(f); onPage(f); }}
          onClose={() => { const list = [...scanned.current]; if (list.length) setPages(list); void read(list); }} />
      )}
    </div>
  );
}
