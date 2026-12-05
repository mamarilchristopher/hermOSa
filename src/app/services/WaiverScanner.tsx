"use client";
// Waiver scanner (v1.4.0, CHRIS Dec 5): take a photo of each signed waiver page; the app finds the paper's edges,
// straightens it and cleans it up like a scan, then saves it as a waiver page of the entry (same upload as before).
// Staff can drag the four corners, rotate, or keep the plain (uncleaned) crop. Everything runs on the phone: no upload
// until "Save page", and no outside service.
import { useEffect, useRef, useState } from "react";
import { clean, findPaper, insetQuad, pageSize, rotate90, warp, type Px, type Quad } from "@/lib/docScan";
import { IconCamera, IconImage, IconRotate, IconScan } from "@/components/Icons";

const SOURCE_MAX = 4000; // longest side kept from the camera photo (a 12 MP photo is 4000 × 3000)
const PAGE_MAX = 3200; // longest side of the saved page (~270 dpi on an A4 / Letter page)
const DETECT_MAX = 400;
const VIEW_MAX = 1400;

type Stage = "shoot" | "adjust" | "result";

function loadImage(file: File) {
  const url = URL.createObjectURL(file);
  return new Promise<HTMLImageElement>((ok, bad) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => bad(new Error("decode"));
    i.src = url;
  }).finally(() => setTimeout(() => URL.revokeObjectURL(url), 0));
}

/** The image drawn on a canvas, shrunk so its longest side is at most max. */
function canvasOf(src: CanvasImageSource, w: number, h: number, max: number) {
  const s = Math.min(1, max / Math.max(w, h, 1));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
const pixels = (c: HTMLCanvasElement): Px => {
  const d = c.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
  return { data: d.data, width: d.width, height: d.height };
};
const toCanvas = (p: Px) => {
  const c = document.createElement("canvas");
  c.width = p.width; c.height = p.height;
  c.getContext("2d")!.putImageData(new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height), 0, 0);
  return c;
};
const blobOf = (c: HTMLCanvasElement) => new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.92));
const nextFrame = () => new Promise<void>((ok) => requestAnimationFrame(() => setTimeout(ok, 20)));

/**
 * The full-screen scanner. have = waiver pages already on the entry (so labels say "page 2"); onPage gets each saved
 * page as a JPEG file; onPlain gets a photo the phone can't read (e.g. HEIC outside Safari) to add as is.
 */
export function WaiverScanner({ have, onPage, onPlain, onClose, max = 2 }: { have: number; onPage: (f: File) => void; onPlain: (f: File) => void; onClose: () => void; /** pages to scan before it closes by itself (3 = waiver pages + payment slip) */ max?: number }) {
  const [stage, setStage] = useState<Stage>("shoot");
  const [saved, setSaved] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [view, setView] = useState<{ url: string; w: number; h: number } | null>(null);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [found, setFound] = useState(true);
  const [mode, setMode] = useState<"clean" | "plain">("clean");
  const [result, setResult] = useState<string | null>(null);
  const [badFile, setBadFile] = useState<File | null>(null);
  const source = useRef<HTMLCanvasElement | null>(null);
  const pages = useRef<{ plain: Px; clean: Px | null } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<number | null>(null);
  const page = have + saved + 1;

  useEffect(() => () => { if (view) URL.revokeObjectURL(view.url); }, [view]);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result); }, [result]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", esc); document.body.style.overflow = prev; };
  }, [busy, onClose]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setNote(null); setBadFile(null); setBusy("Opening photo…");
    await nextFrame();
    try {
      const img = await loadImage(file);
      const W = img.naturalWidth, H = img.naturalHeight;
      source.current = canvasOf(img, W, H, SOURCE_MAX);
      const viewC = canvasOf(source.current, source.current.width, source.current.height, VIEW_MAX);
      const det = canvasOf(source.current, source.current.width, source.current.height, DETECT_MAX);
      const q = findPaper(pixels(det));
      const k = viewC.width / det.width;
      setFound(!!q);
      setQuad(q ? (q.map((p) => ({ x: p.x * k, y: p.y * k })) as Quad) : insetQuad(viewC.width, viewC.height));
      const b = await blobOf(viewC);
      setView({ url: URL.createObjectURL(b!), w: viewC.width, h: viewC.height });
      setStage("adjust");
    } catch {
      setBadFile(file);
      setNote("This phone can't open that photo type for scanning. Take the photo with the button above, or add it as a plain page.");
    } finally { setBusy(null); }
  };

  const showResult = async (m: "clean" | "plain") => {
    const p = pages.current!;
    if (m === "clean" && !p.clean) { setBusy("Cleaning up…"); await nextFrame(); p.clean = clean(p.plain); }
    const b = await blobOf(toCanvas(m === "clean" ? p.clean! : p.plain));
    setResult(URL.createObjectURL(b!));
    setMode(m); setBusy(null);
  };

  const crop = async () => {
    if (!source.current || !quad || !view) return;
    setBusy("Straightening…");
    await nextFrame();
    const k = source.current.width / view.w;
    const q = quad.map((p) => ({ x: p.x * k, y: p.y * k })) as Quad;
    const { w, h } = pageSize(q, PAGE_MAX);
    pages.current = { plain: warp(pixels(source.current), q, w, h), clean: null };
    await showResult(mode);
    setStage("result");
  };

  const turn = async () => {
    const p = pages.current;
    if (!p) return;
    setBusy("Turning…");
    await nextFrame();
    p.plain = rotate90(p.plain);
    p.clean = p.clean ? rotate90(p.clean) : null;
    await showResult(mode);
  };

  const save = async () => {
    const p = pages.current;
    if (!p) return;
    setBusy("Saving page…");
    await nextFrame();
    const b = await blobOf(toCanvas(mode === "clean" ? (p.clean ?? clean(p.plain)) : p.plain));
    if (!b) { setBusy(null); setNote("Could not make the page. Try again."); return; }
    const now = Date.now();
    onPage(new File([b], `waiver-scan-${now}.jpg`, { type: "image/jpeg", lastModified: now }));
    const total = have + saved + 1;
    setSaved((n) => n + 1);
    pages.current = null; source.current = null;
    setResult(null); setView(null); setQuad(null); setBusy(null);
    if (total >= max) { onClose(); return; }
    setNote(total >= 2 ? `Page ${total} saved. Scan the payment slip too if there is one, or tap Done.` : `Page ${total} saved. Now scan page ${total + 1}.`);
    setStage("shoot");
  };

  // Corner dragging (mouse and touch), in the coordinates of the on-screen photo.
  const at = (e: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(view!.w, ((e.clientX - r.left) / r.width) * view!.w)), y: Math.max(0, Math.min(view!.h, ((e.clientY - r.top) / r.height) * view!.h)) };
  };
  const down = (i: number) => (e: React.PointerEvent) => { e.preventDefault(); drag.current = i; svgRef.current?.setPointerCapture(e.pointerId); };
  const move = (e: React.PointerEvent) => {
    if (drag.current === null || !quad) return;
    const p = at(e), i = drag.current;
    setQuad((q) => q && (q.map((v, j) => (j === i ? p : v)) as Quad));
  };
  const up = () => { drag.current = null; };
  const r = view ? Math.max(view.w, view.h) / 34 : 10;

  return (
    <div className="modal-back scan-back" role="dialog" aria-modal="true" aria-labelledby="scan-title">
      <div className="card modal scan-modal" onClick={(e) => e.stopPropagation()}>
        <div className="scan-head">
          <h2 id="scan-title"><IconScan />Scan waiver · page {page}</h2>
          <button type="button" className="secondary small" onClick={onClose} disabled={!!busy}>Close</button>
        </div>

        {stage === "shoot" && (
          <div className="scan-shoot">
            {note && <p className="small" style={{ color: badFile ? "var(--bad)" : "var(--good)" }}>{note}</p>}
            <ul className="small muted scan-tips">
              <li>Lay the page flat on a darker table, in good light.</li>
              <li>Hold the phone straight above it so the whole page fits, with a little table around it.</li>
              <li>One paper per photo: page 1, then page 2{max > 2 ? ", then the payment slip if there is one" : ""}.</li>
            </ul>
            <label className="button scan-big">
              <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
              <IconCamera size={22} />Take photo of page {page}
            </label>
            <label className="button secondary scan-big">
              <input type="file" accept="image/*,.heic,.heif" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
              <IconImage size={22} />Choose a photo
            </label>
            {max > 2 && have + saved >= 2 && (
              <button type="button" className="secondary" onClick={onClose} disabled={!!busy}>Done, no payment slip</button>
            )}
            {badFile && (
              <button type="button" className="secondary" onClick={() => { onPlain(badFile); setBadFile(null); setNote(null); setSaved((n) => n + 1); if (have + saved + 1 >= max) onClose(); }}>
                Add it as a plain page</button>
            )}
          </div>
        )}

        {stage === "adjust" && view && quad && (
          <div className="scan-stage">
            <p className="small muted">{found ? "Check the gold corners sit on the page's corners. Drag any that are off." : "Couldn't find the page's edges. Drag the 4 gold corners onto the page's corners."}</p>
            <div className="scan-frame">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={view.url} alt="Waiver photo" draggable={false} />
              <svg ref={svgRef} viewBox={`0 0 ${view.w} ${view.h}`} preserveAspectRatio="none" onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
                <path d={`M0 0H${view.w}V${view.h}H0Z M${quad.map((p) => `${p.x} ${p.y}`).join(" L")}Z`} fillRule="evenodd" className="scan-shade" />
                <polygon points={quad.map((p) => `${p.x},${p.y}`).join(" ")} className="scan-edge" style={{ strokeWidth: r / 4 }} />
                {quad.map((p, i) => (
                  <g key={i} onPointerDown={down(i)} className="scan-handle">
                    <circle cx={p.x} cy={p.y} r={r * 2.2} fill="transparent" />
                    <circle cx={p.x} cy={p.y} r={r} style={{ strokeWidth: r / 3 }} />
                  </g>
                ))}
              </svg>
            </div>
            <div className="fill-row">
              <button type="button" onClick={() => void crop()} disabled={!!busy}><IconScan />Crop and clean</button>
              <button type="button" className="secondary" onClick={() => setQuad(insetQuad(view.w, view.h, 0))} disabled={!!busy}>Use whole photo</button>
              <button type="button" className="secondary" onClick={() => { setStage("shoot"); setView(null); }} disabled={!!busy}>Retake</button>
            </div>
          </div>
        )}

        {stage === "result" && result && (
          <div className="scan-stage">
            <div className="segmented scan-seg" role="group" aria-label="Look">
              <button type="button" className={mode === "clean" ? "on" : ""} aria-pressed={mode === "clean"} disabled={!!busy} onClick={() => void showResult("clean")}>Clean scan</button>
              <button type="button" className={mode === "plain" ? "on" : ""} aria-pressed={mode === "plain"} disabled={!!busy} onClick={() => void showResult("plain")}>Plain photo</button>
            </div>
            <div className="scan-frame result">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={result} alt={`Scanned waiver page ${page}`} />
            </div>
            <p className="small muted">Make sure the client&apos;s name, the SL code and the signature are easy to read.</p>
            <div className="fill-row">
              <button type="button" onClick={() => void save()} disabled={!!busy}>Save page {page}</button>
              <button type="button" className="secondary" onClick={() => void turn()} disabled={!!busy}><IconRotate />Rotate</button>
              <button type="button" className="secondary" onClick={() => setStage("adjust")} disabled={!!busy}>Fix corners</button>
            </div>
          </div>
        )}

        {busy && <div className="scan-veil" aria-live="polite"><span>{busy}</span></div>}
      </div>
    </div>
  );
}
