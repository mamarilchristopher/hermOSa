import { describe, expect, it } from "vitest";
import { medsIds, withoutMeds } from "../../src/lib/meds";

describe("meds are left out of service rankings", () => {
  const svcs = [{ id: "a", name: "Hiko Deluxe" }, { id: "m", name: "Meds Package (Mupirocin + Clindamycin)", is_meds: true }, { id: "c", name: "L-Carnitine", is_meds: false }];
  it("finds the meds", () => expect([...medsIds(svcs)]).toEqual(["m"]));
  it("drops meds lines only", () => {
    const logs = [{ service_id: "a", n: 1 }, { service_id: "m", n: 2 }, { service_id: "c", n: 3 }, { service_id: "x", n: 4 }];
    expect(withoutMeds(logs, svcs).map((l) => l.n)).toEqual([1, 3, 4]);
  });
  it("keeps everything when the services list is missing", () => expect(withoutMeds([{ service_id: "m" }], null)).toHaveLength(1));
});
