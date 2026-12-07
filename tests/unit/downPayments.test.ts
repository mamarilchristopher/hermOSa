// update-0123 (CHRIS Dec 7): the client's unused down payment comes off their later bill. DEMO data.
import { describe, expect, it } from "vitest";
import { dpFor, dpKey, dpNote, type OpenDp } from "../../src/lib/downPayments";

const dp = (id: string, client: string, cents: number, date: string): OpenDp =>
  ({ id, client, cents, date, branch_id: "b", log_no: null, state: "APPROVED", for_id: null, for_name: null });
const list = [dp("1", "DEMO Liza Cruz", 100000, "2026-12-02"), dp("2", "Ma. Bea Santos", 50000, "2026-12-08"), dp("3", "Jo", 50000, "2026-12-01")];

describe("down payments", () => {
  it("finds the same client's DP, paid on or before the service day", () => {
    expect(dpFor(list, "demo liza  cruz", "2026-12-07").map((d) => d.id)).toEqual(["1"]);
    expect(dpFor(list, "Ma Bea Santos", "2026-12-07")).toEqual([]); // paid after that day
    expect(dpFor(list, "MA. BEA SANTOS", "2026-12-08").map((d) => d.id)).toEqual(["2"]);
    expect(dpFor(list, "Liza", "2026-12-07")).toEqual([]);
    expect(dpFor(list, "Jo", "2026-12-07")).toEqual([]); // too short to match safely
  });
  it("names ignore accents, case, dots and spaces", () => {
    expect(dpKey("Niña Dela Peña")).toBe(dpKey("nina dela pena"));
  });
  it("writes the price note", () => {
    const php = (c: number) => `₱${(c / 100).toLocaleString("en-PH")}`;
    expect(dpNote([{ cents: 100000, date: "2026-12-02" }], "", php)).toBe("After ₱1,000 DP (Dec 2)");
    expect(dpNote([{ cents: 100000, date: "2026-12-02" }, { cents: 50000, date: "2026-12-03" }], "10% promo", php)).toBe("10% promo · After ₱1,500 DP (Dec 2, Dec 3)");
  });
});
