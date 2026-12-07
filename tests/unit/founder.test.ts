import { describe, expect, it } from "vitest";
import { adWindow, adsByBranch, bookingFunnel, branchNote, compare, frames, funnelNote, returnNote, serviceNote } from "../../src/lib/founder";

describe("Founder dashboard (CHRIS Dec 5)", () => {
  it("week = last 7 full days vs the average of the 4 weeks before; 4 weeks = vs the 28 days before", () => {
    const w = frames("2026-12-04", "week");
    expect(w.cur).toEqual({ from: "2026-11-28", to: "2026-12-04" });
    expect(w.prev.map((x) => x.from)).toEqual(["2026-11-21", "2026-11-14", "2026-11-07", "2026-10-31"]);
    expect(w.prev[0].to).toBe("2026-11-27");
    const m = frames("2026-12-04", "month");
    expect(m.cur.from).toBe("2026-11-07");
    expect(m.prev).toEqual([{ from: "2026-10-10", to: "2026-11-06" }]);
  });

  it("compare sums the current window and averages the earlier ones, without rounding the current sum", () => {
    const f = frames("2026-12-04", "week");
    const c = compare([
      { key: "A", date: "2026-12-01", cents: 1000_00 }, { key: "A", date: "2026-12-04", cents: 50 },
      { key: "A", date: "2026-11-25", cents: 400_00 }, { key: "A", date: "2026-11-10", cents: 400_00 }, // 2 of 4 weeks
      { key: "A", date: "2026-10-01", cents: 999_99 }, // outside
    ], f).get("A")!;
    expect(c.cur).toBe(100050);
    expect(c.base).toBe(20000); // (40000 + 40000) / 4
    expect(c.change).toBeCloseTo(100050 / 20000 - 1);
  });

  it("ads: spend with VAT and chats per branch, only Hermosa pages, ending on the feed's last day", () => {
    const rows = [
      { d: "2026-11-27", page: "257589974108824", sp: 100, m: 4 }, { d: "2026-11-26", page: "257589974108824", sp: "50.5", m: "1" },
      { d: "2026-11-27", page: "999", sp: 500, m: 9 }, { d: "2026-10-01", page: "103117851723422", sp: 70, m: 1 },
    ];
    const w = adWindow("2026-12-04", "2026-11-27", "week")!;
    expect(w).toEqual({ from: "2026-11-21", to: "2026-11-27" });
    const a = adsByBranch(rows, w);
    expect(a.get("MARIKINA")).toEqual({ spend: Math.round(150.5 * 100 * 1.12), chats: 5 });
    expect(a.has("QC_MAIN")).toBe(false);
    expect(adWindow("2026-12-04", null, "week")).toBeNull();
  });

  it("booking funnel: logged in the window, due in the window (not cancelled), and came in", () => {
    const w = { from: "2026-11-28", to: "2026-12-04" };
    const f = bookingFunnel([
      { branch_id: "B", booked_on: "2026-11-29", appointment_date: "2026-11-30", status: "DONE" },
      { branch_id: "B", booked_on: "2026-11-20", appointment_date: "2026-12-01", status: "NO_SHOW" },
      { branch_id: "B", booked_on: "2026-12-02", appointment_date: "2026-12-09", status: "BOOKED" },
      { branch_id: "B", booked_on: "2026-11-29", appointment_date: "2026-12-02", status: "CANCELLED" },
    ], w).get("B");
    expect(f).toEqual({ booked: 3, due: 2, came: 1 });
  });

  it("notes name the weakest branch, the floor, the leak and the service to push from the numbers", () => {
    expect(branchNote([{ name: "Fairview", cur: 70_000_00, base: 100_000_00, change: -0.3 }, { name: "QC Main", cur: 120_000_00, base: 100_000_00, change: 0.2 }], "usual"))
      .toBe("Fairview is 30% below its usual (₱70,000 vs ₱100,000, usual); QC Main is the strongest at +20%. Fairview is the branch to help first: more leads, a promo on its page, or a check on staffing and follow-ups.");
    expect(returnNote([{ name: "Marikina", ratio: 9.2, spend: 1, sales: 1 }, { name: "Fairview", ratio: 2.1, spend: 1, sales: 1 }], 3.5)).toContain("Fairview is under the ₱3.5 floor");
    expect(funnelNote([{ name: "QC Main", chats: 100, booked: 40, due: 30, came: 27 }, { name: "Fairview", chats: 50, booked: 5, due: 10, came: 4 }]))
      .toContain("Fairview turns the fewest ad chats into bookings (10%, vs 40% at QC Main)");
    expect(serviceNote([{ name: "Hiko Deluxe", cur: 5, base: 10, change: -0.5 }])).toContain("Push Hiko Deluxe this week");
  });
});

describe("Founder decision rail (v1.10.0)", () => {
  it("branch move: furthest below usual, or all at/above", async () => {
    const { branchMove } = await import("../../src/lib/founder");
    const m = branchMove([{ name: "QC", cur: 182400_00, base: 170500_00, change: 0.07 }, { name: "Fairview", cur: 61300_00, base: 88900_00, change: -0.31 }]);
    expect(m).toMatchObject({ title: "Fairview", tone: "bad" });
    expect(m.detail).toBe("₱61,300 · 31% below usual (₱88,900)");
    expect(branchMove([{ name: "QC", cur: 2, base: 1, change: 1 }]).tone).toBe("good");
    expect(branchMove([{ name: "QC", cur: 2, base: 0, change: null }]).tone).toBe("neu");
  });
  it("ads move: from the weakest under the floor to the best; else add to the best", async () => {
    const { adsMove } = await import("../../src/lib/founder");
    const rows = [{ name: "Fairview", ratio: 2.7 }, { name: "Sta. Maria", ratio: 7.6 }, { name: "QC", ratio: null }];
    expect(adsMove(rows, 3.5).title).toBe("Move from Fairview to Sta. Maria");
    expect(adsMove([{ name: "A", ratio: 5 }, { name: "B", ratio: 6 }], 3.5)).toMatchObject({ title: "Add to B", tone: "good" });
    expect(adsMove([{ name: "A", ratio: 2 }], 3.5).title).toBe("Cut A");
    expect(adsMove([{ name: "A", ratio: null }], 3.5).tone).toBe("neu");
  });
  it("service move: biggest seller slipping 10%+, else fastest riser", async () => {
    const { serviceMove } = await import("../../src/lib/founder");
    const rows = [{ name: "Hiko Deluxe", cur: 9, base: 8, change: 0.14 }, { name: "Ultra Max", cur: 7, base: 8.4, change: -0.17 }, { name: "Jawtox", cur: 1, base: 0.5, change: 1 }];
    expect(serviceMove(rows)).toMatchObject({ title: "Ultra Max", tone: "bad" });
    expect(serviceMove(rows.filter((r) => r.name !== "Ultra Max")).title).toBe("Jawtox");
    expect(serviceMove([]).tone).toBe("neu");
  });
  it("splitNote keeps decimals whole", async () => {
    const { splitNote } = await import("../../src/lib/founder");
    expect(splitNote("Each ₱1 went with ₱7.6 at A. Rest here. More.")).toEqual(["Each ₱1 went with ₱7.6 at A.", "Rest here. More."]);
    expect(splitNote("One line")).toEqual(["One line", ""]);
    expect(splitNote("Best at Sta. Maria and QC. Next.")).toEqual(["Best at Sta. Maria and QC.", "Next."]);
  });
});
