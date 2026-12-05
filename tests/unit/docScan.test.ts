import { describe, expect, it } from "vitest";
import { clean, findPaper, homography, insetQuad, pageSize, rotate90, warp, type Px, type Quad } from "../../src/lib/docScan";

const inQuad = (q: Quad, x: number, y: number) => {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    const s = Math.sign(c);
    if (s && sign && s !== sign) return false;
    if (s) sign = s;
  }
  return true;
};

/** A dark wooden-ish table with a tilted off-white page and some "text" lines. */
function photo(w: number, h: number, q: Quad, table = [70, 50, 35], paper = [235, 230, 220]): Px {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const on = inQuad(q, x + 0.5, y + 0.5);
    const c = on ? (y % 12 < 2 && x % 40 < 30 ? [40, 40, 120] : paper) : table;
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  }
  return { data, width: w, height: h };
}

describe("finding the waiver in a photo", () => {
  const truth: Quad = [{ x: 70, y: 40 }, { x: 320, y: 60 }, { x: 300, y: 380 }, { x: 50, y: 360 }];
  it("finds the four corners of a tilted page on a dark table", () => {
    const q = findPaper(photo(400, 420, truth))!;
    expect(q).not.toBeNull();
    q.forEach((p, i) => { expect(Math.abs(p.x - truth[i].x)).toBeLessThan(6); expect(Math.abs(p.y - truth[i].y)).toBeLessThan(6); });
  });
  it("gives up (staff drag the corners) on a white page on a white table", () => {
    expect(findPaper(photo(300, 300, truth, [228, 226, 222]))).toBeNull();
  });
  it("gives up when the page already fills the photo", () => {
    expect(findPaper(photo(200, 200, [{ x: -5, y: -5 }, { x: 205, y: -5 }, { x: 205, y: 205 }, { x: -5, y: 205 }]))).toBeNull();
  });
  it("the fallback is a gentle inset of the whole photo", () => {
    expect(insetQuad(100, 200)).toEqual([{ x: 6, y: 12 }, { x: 94, y: 12 }, { x: 94, y: 188 }, { x: 6, y: 188 }]);
  });
});

describe("straightening", () => {
  it("maps the page corners exactly", () => {
    const q: Quad = [{ x: 10, y: 20 }, { x: 300, y: 5 }, { x: 320, y: 400 }, { x: 0, y: 380 }];
    const [a, b, c, d, e, f, g, h] = homography(200, 300, q);
    const at = (x: number, y: number) => { const z = g * x + h * y + 1; return [(a * x + b * y + c) / z, (d * x + e * y + f) / z]; };
    [[0, 0], [200, 0], [200, 300], [0, 300]].forEach(([x, y], i) => {
      const [X, Y] = at(x, y);
      expect(X).toBeCloseTo(q[i].x, 6); expect(Y).toBeCloseTo(q[i].y, 6);
    });
  });
  it("page size follows the longer sides and caps at A4 300 dpi", () => {
    expect(pageSize([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 110, y: 200 }, { x: 0, y: 200 }])).toEqual({ w: 110, h: 200 });
    expect(pageSize([{ x: 0, y: 0 }, { x: 3000, y: 0 }, { x: 3000, y: 6000 }, { x: 0, y: 6000 }])).toEqual({ w: 1754, h: 3508 });
  });
  it("a page shot at an angle snaps to the real paper shape when close (Letter, A4, Legal)", () => {
    expect(pageSize([{ x: 0, y: 0 }, { x: 835, y: 0 }, { x: 835, y: 1000 }, { x: 0, y: 1000 }])).toEqual({ w: 773, h: 1000 }); // Letter
    expect(pageSize([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 690 }, { x: 0, y: 690 }])).toEqual({ w: 1000, h: 707 }); // A4 sideways
    expect(pageSize([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }, { x: 0, y: 1000 }])).toEqual({ w: 1000, h: 1000 }); // square: left as is
  });
  it("the straightened page holds only paper, not the table", () => {
    const truth: Quad = [{ x: 70, y: 40 }, { x: 320, y: 60 }, { x: 300, y: 380 }, { x: 50, y: 360 }];
    const src = photo(400, 420, truth);
    const { w, h } = pageSize(truth);
    const page = warp(src, truth, w, h);
    let table = 0;
    for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) {
      const i = (y * w + x) * 4;
      if (page.data[i] < 90 && page.data[i + 2] < 60) table++;
    }
    expect(table).toBe(0);
  });
});

describe("clean scan", () => {
  it("turns shadowed, cream paper white and keeps ink dark and blue", () => {
    const w = 200, h = 200;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const shade = 1 - 0.35 * (x / w); // a shadow across the page
      const ink = y % 20 < 3 && x > 20 && x < 180;
      const c = ink ? [30, 30, 110] : [225, 215, 195];
      data[i] = c[0] * shade; data[i + 1] = c[1] * shade; data[i + 2] = c[2] * shade; data[i + 3] = 255;
    }
    const out = clean({ data, width: w, height: h });
    const px = (x: number, y: number) => Array.from(out.data.slice((y * w + x) * 4, (y * w + x) * 4 + 3));
    for (const x of [10, 100, 190]) px(x, 10).forEach((v) => expect(v).toBeGreaterThan(245)); // paper, light and shadowed
    const ink = px(100, 1);
    expect(ink[0]).toBeLessThan(80);
    expect(ink[2]).toBeGreaterThan(ink[0] + 40);
  });
  it("rotates a page a quarter turn clockwise", () => {
    const img: Px = { data: new Uint8ClampedArray([1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 4, 0, 0, 255, 5, 0, 0, 255, 6, 0, 0, 255]), width: 3, height: 2 };
    const r = rotate90(img);
    expect([r.width, r.height]).toEqual([2, 3]);
    expect(Array.from(r.data).filter((_, i) => i % 4 === 0)).toEqual([4, 1, 5, 2, 6, 3]);
  });
});
