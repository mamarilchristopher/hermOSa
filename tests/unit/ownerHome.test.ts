import { describe, expect, it } from "vitest";
import { activeOf, type Hub } from "../../src/components/NavLinks";
import { menuFor } from "../../src/lib/hubs";

describe("Founder is a tab on the owners' Home (v1.12.1)", () => {
  const owner = [{ role: "OWNER", branch_id: null }];
  const gm = [{ role: "MANAGER", branch_id: null }];
  it("gives owners Home, Founder and My day under Home, and no Founder under Business", () => {
    const hubs = menuFor(owner);
    expect(hubs.find((h) => h.key === "home")!.tabs.map((t) => t.label)).toEqual(["Home", "Founder", "My day"]);
    expect(hubs.find((h) => h.key === "business")!.tabs.some((t) => t.href === "/business/founder")).toBe(false);
    expect(activeOf(hubs as Hub[], "/business/founder").hub).toBe("home");
  });
  it("leaves the GM's and staff's Home as it was", () => {
    expect(menuFor(gm).find((h) => h.key === "home")!.tabs.map((t) => t.href)).toEqual(["/me", "/focus"]);
    expect(menuFor([{ role: "CSR", branch_id: "b1" }]).find((h) => h.key === "home")!.tabs.map((t) => t.href)).toEqual(["/me"]);
    expect(menuFor([{ role: "OWNER", branch_id: "b1" }]).find((h) => h.key === "home")!.tabs.some((t) => t.href === "/business/founder")).toBe(false);
  });
});
