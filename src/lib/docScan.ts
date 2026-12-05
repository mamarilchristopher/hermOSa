// Waiver scanner math (v1.4.0, CHRIS Dec 5): find the paper in a photo, straighten it, and clean it up like a scan.
// Pure functions on RGBA pixel arrays (no DOM), so they run in tests and in the browser alike. No libraries.

export type Pt = { x: number; y: number };
/** Corners in order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Pt, Pt, Pt, Pt];
export type Px = { data: Uint8ClampedArray; width: number; height: number };

/** A gentle inset of the whole photo: used when the paper can't be found, so staff drag the corners themselves. */
export const insetQuad = (w: number, h: number, f = 0.06): Quad => [
  { x: w * f, y: h * f }, { x: w * (1 - f), y: h * f }, { x: w * (1 - f), y: h * (1 - f) }, { x: w * f, y: h * (1 - f) },
];

function otsu(hist: Uint32Array, total: number) {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, t = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; t = i; }
  }
  return t;
}

/**
 * Finds the paper: the largest bright, colourless region of a (small, ~400px) photo. Its corners are the region's points
 * furthest toward each corner of the photo (works up to ~45° tilt). Returns null when no clear page stands out, e.g. a
 * white page on a white table, or a page that already fills the photo.
 */
export function findPaper(img: Px): Quad | null {
  const { data, width: w, height: h } = img;
  const n = w * h;
  const score = new Uint8Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const s = Math.max(0, Math.min(255, Math.round(l - sat)));
    score[i] = s; hist[s]++;
  }
  const t = otsu(hist, n);
  // Background and paper must actually differ, or the threshold is splitting noise.
  let lo = 0, hi = 0, loN = 0, hiN = 0;
  for (let i = 0; i < 256; i++) { if (i > t) { hi += i * hist[i]; hiN += hist[i]; } else { lo += i * hist[i]; loN += hist[i]; } }
  if (!loN || !hiN || hi / hiN - lo / loN < 40) return null;

  // Largest 4-connected bright region.
  const label = new Int32Array(n);
  const stack = new Int32Array(n);
  let bestLabel = 0, bestSize = 0, next = 0;
  for (let i = 0; i < n; i++) {
    if (score[i] <= t || label[i]) continue;
    next++;
    let top = 0, size = 0;
    stack[top++] = i; label[i] = next;
    while (top) {
      const p = stack[--top]; size++;
      const x = p % w;
      if (x > 0 && !label[p - 1] && score[p - 1] > t) { label[p - 1] = next; stack[top++] = p - 1; }
      if (x < w - 1 && !label[p + 1] && score[p + 1] > t) { label[p + 1] = next; stack[top++] = p + 1; }
      if (p >= w && !label[p - w] && score[p - w] > t) { label[p - w] = next; stack[top++] = p - w; }
      if (p < n - w && !label[p + w] && score[p + w] > t) { label[p + w] = next; stack[top++] = p + w; }
    }
    if (size > bestSize) { bestSize = size; bestLabel = next; }
  }
  if (bestSize < n * 0.12 || bestSize > n * 0.97) return null;

  let tl = { v: Infinity, x: 0, y: 0 }, br = { v: -Infinity, x: 0, y: 0 }, tr = { v: -Infinity, x: 0, y: 0 }, bl = { v: Infinity, x: 0, y: 0 };
  let edges = 0;
  for (let i = 0; i < n; i++) {
    if (label[i] !== bestLabel) continue;
    const x = i % w, y = (i - x) / w;
    const s = x + y, d = x - y;
    if (s < tl.v) tl = { v: s, x, y };
    if (s > br.v) br = { v: s, x, y };
    if (d > tr.v) tr = { v: d, x, y };
    if (d < bl.v) bl = { v: d, x, y };
  }
  // A region hugging 3+ photo edges is the table or wall, not a page lying inside the photo.
  const m = 2;
  const xs = [tl.x, tr.x, br.x, bl.x], ys = [tl.y, tr.y, br.y, bl.y];
  if (Math.min(...xs) <= m) edges++;
  if (Math.max(...xs) >= w - 1 - m) edges++;
  if (Math.min(...ys) <= m) edges++;
  if (Math.max(...ys) >= h - 1 - m) edges++;
  if (edges >= 3) return null;
  // Pull each corner ~1% toward the middle so no sliver of table shows at the page's edges (forms have wide margins).
  const cx = (tl.x + tr.x + br.x + bl.x) / 4, cy = (tl.y + tr.y + br.y + bl.y) / 4;
  const pull = (p: { x: number; y: number }) => ({ x: p.x + (cx - p.x) * 0.012, y: p.y + (cy - p.y) * 0.012 });
  const q: Quad = [pull(tl), pull(tr), pull(br), pull(bl)];
  return quadArea(q) < n * 0.1 ? null : q;
}

export function quadArea(q: Quad) {
  let a = 0;
  for (let i = 0; i < 4; i++) { const p = q[i], r = q[(i + 1) % 4]; a += p.x * r.y - r.x * p.y; }
  return Math.abs(a) / 2;
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
/** Width ÷ height of Letter, A4 and Legal (portrait). */
const PAPER = [8.5 / 11, 210 / 297, 8.5 / 14];

/** Output page size for a quad: the longer of each pair of opposite sides, capped (A4 at 300 dpi is 2480 × 3508). */
export function pageSize(q: Quad, maxSide = 3508) {
  let w = Math.max(dist(q[0], q[1]), dist(q[3], q[2]));
  let h = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  // A photo taken at an angle stretches the page; when it's close to a real paper shape (Letter, A4, Legal, either
  // way up), use that exact shape so the text isn't squashed.
  const r = w / h;
  let best = 0, gap = 0.09;
  for (const p of PAPER) for (const k of [p, 1 / p]) { const g = Math.abs(r / k - 1); if (g < gap) { gap = g; best = k; } }
  if (best) { if (best < 1) w = h * best; else h = w / best; }
  const s = Math.min(1, maxSide / Math.max(w, h));
  w = Math.max(1, Math.round(w * s)); h = Math.max(1, Math.round(h * s));
  return { w, h };
}

/** Homography taking the output rectangle (0,0)-(w,h) onto the quad: returns [a..h] with x' = (ax+by+c)/(gx+hy+1). */
export function homography(w: number, h: number, q: Quad): number[] {
  const src: Pt[] = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: X, y: Y } = q[i];
    A.push([x, y, 1, 0, 0, 0, -x * X, -y * X, X]);
    A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y, Y]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    const d = A[c][c] || 1e-12;
    for (let k = c; k < 9; k++) A[c][k] /= d;
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c];
      if (f) for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
    }
  }
  return A.map((row) => row[8]);
}

/** Straightens the quad of src into a w × h page (bilinear sampling). */
export function warp(src: Px, q: Quad, w: number, h: number): Px {
  const [a, b, c, d, e, f, g, hh] = homography(w, h, q);
  const out = new Uint8ClampedArray(w * h * 4);
  const sd = src.data, sw = src.width, sh = src.height;
  for (let y = 0; y < h; y++) {
    const yy = y + 0.5;
    for (let x = 0; x < w; x++) {
      const xx = x + 0.5;
      const z = g * xx + hh * yy + 1;
      let sx = (a * xx + b * yy + c) / z - 0.5, sy = (d * xx + e * yy + f) / z - 0.5;
      if (sx < 0) sx = 0; else if (sx > sw - 1) sx = sw - 1;
      if (sy < 0) sy = 0; else if (sy > sh - 1) sy = sh - 1;
      const x0 = sx | 0, y0 = sy | 0, x1 = x0 < sw - 1 ? x0 + 1 : x0, y1 = y0 < sh - 1 ? y0 + 1 : y0;
      const fx = sx - x0, fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
      const o = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) {
        const top = sd[i00 + k] + (sd[i10 + k] - sd[i00 + k]) * fx;
        const bot = sd[i01 + k] + (sd[i11 + k] - sd[i01 + k]) * fx;
        out[o + k] = top + (bot - top) * fy;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * "Clean scan": evens out shadows and the paper's colour to white while keeping ink colour (blue signatures stay blue).
 * The paper's own brightness is estimated block by block (bright end of each block, spread to neighbours so big
 * signatures don't count as paper), then every pixel is divided by it and the near-white tones are pushed to white.
 */
export function clean(img: Px): Px {
  const { data, width: w, height: h } = img;
  const B = Math.max(16, Math.round(Math.max(w, h) / 40));
  const gw = Math.ceil(w / B), gh = Math.ceil(h / B);
  const bg = new Float32Array(gw * gh * 3);
  const lum = new Float32Array(gw * gh);
  const step = Math.max(1, Math.round(B / 12));
  const samples: number[] = [];
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    samples.length = 0;
    const x1 = Math.min(w, (gx + 1) * B), y1 = Math.min(h, (gy + 1) * B);
    for (let y = gy * B; y < y1; y += step) for (let x = gx * B; x < x1; x += step) {
      const i = (y * w + x) * 4;
      samples.push(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2], i);
    }
    const ls: number[] = [];
    for (let s = 0; s < samples.length; s += 2) ls.push(samples[s]);
    ls.sort((p, q) => p - q);
    const cut = ls[Math.floor(ls.length * 0.9)] ?? 255;
    let r = 0, g = 0, b = 0, k = 0;
    for (let s = 0; s < samples.length; s += 2) if (samples[s] >= cut) { const i = samples[s + 1]; r += data[i]; g += data[i + 1]; b += data[i + 2]; k++; }
    const j = gy * gw + gx;
    k = k || 1;
    bg[j * 3] = r / k; bg[j * 3 + 1] = g / k; bg[j * 3 + 2] = b / k;
    lum[j] = 0.299 * bg[j * 3] + 0.587 * bg[j * 3 + 1] + 0.114 * bg[j * 3 + 2];
  }
  // 3×3 "brightest neighbour" then a 3×3 blur.
  const pass = (fn: (gx: number, gy: number) => [number, number, number]) => {
    const o = new Float32Array(bg.length);
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) { const v = fn(gx, gy); o.set(v, (gy * gw + gx) * 3); }
    bg.set(o);
    for (let j = 0; j < lum.length; j++) lum[j] = 0.299 * bg[j * 3] + 0.587 * bg[j * 3 + 1] + 0.114 * bg[j * 3 + 2];
  };
  pass((gx, gy) => {
    let best = gy * gw + gx;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = gx + dx, y = gy + dy;
      if (x >= 0 && y >= 0 && x < gw && y < gh && lum[y * gw + x] > lum[best]) best = y * gw + x;
    }
    return [bg[best * 3], bg[best * 3 + 1], bg[best * 3 + 2]];
  });
  pass((gx, gy) => {
    let r = 0, g = 0, b = 0, k = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = gx + dx, y = gy + dy;
      if (x >= 0 && y >= 0 && x < gw && y < gh) { const j = (y * gw + x) * 3; r += bg[j]; g += bg[j + 1]; b += bg[j + 2]; k++; }
    }
    return [r / k, g / k, b / k];
  });

  // Tone curve: paper (≥ ~92% of its own brightness) to white, ink darker.
  const curve = new Uint8ClampedArray(1024);
  for (let i = 0; i < 1024; i++) { const v = Math.min(1, i / 1023 / 0.92); curve[i] = Math.round(255 * Math.pow(v, 1.6)); }
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) {
    let gy = (y + 0.5) / B - 0.5; if (gy < 0) gy = 0; if (gy > gh - 1) gy = gh - 1;
    const y0 = gy | 0, y1 = y0 < gh - 1 ? y0 + 1 : y0, fy = gy - y0;
    for (let x = 0; x < w; x++) {
      let gx = (x + 0.5) / B - 0.5; if (gx < 0) gx = 0; if (gx > gw - 1) gx = gw - 1;
      const x0 = gx | 0, x1 = x0 < gw - 1 ? x0 + 1 : x0, fx = gx - x0;
      const a = (y0 * gw + x0) * 3, b = (y0 * gw + x1) * 3, c = (y1 * gw + x0) * 3, d = (y1 * gw + x1) * 3;
      const i = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) {
        const t = bg[a + k] + (bg[b + k] - bg[a + k]) * fx;
        const u = bg[c + k] + (bg[d + k] - bg[c + k]) * fx;
        const p = Math.max(24, t + (u - t) * fy);
        const v = Math.min(1023, Math.round((data[i + k] / p) * 1023));
        out[i + k] = curve[v];
      }
      out[i + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

/** Turns a page 90° clockwise. */
export function rotate90(img: Px): Px {
  const { data, width: w, height: h } = img;
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = (y * w + x) * 4, d = (x * h + (h - 1 - y)) * 4;
    out[d] = data[s]; out[d + 1] = data[s + 1]; out[d + 2] = data[s + 2]; out[d + 3] = data[s + 3];
  }
  return { data: out, width: h, height: w };
}
