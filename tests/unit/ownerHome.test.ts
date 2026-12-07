import { describe, expect, it } from "vitest";
import { homeFor, isOwnerGrant, menuFor } from "../../src/lib/hubs";

describe("owners' Home is the Founder dashboard (v1.11.0)", () => {
  const owner = [{ role: "OWNER", branch_id: null }];
  const gm = [{ role: "MANAGER", branch_id: null }];
  const branchOwner = [{ role: "OWNER", branch_id: "b1" }];
  it("lands owners on Founder, everyone else on Home", () => {
    expect(homeFor(owner)).toBe("/business/founder");
    expect(homeFor(gm)).toBe("/me");
    expect(homeFor(branchOwner)).toBe("/me");
    expect(isOwnerGrant([{ role: "CSR", branch_id: null }])).toBe(false);
  });
  it("puts Founder first under Home for owners, with their old Home as My page", () => {
    const home = menuFor(owner).find((h) => h.key === "home")!;
    expect(home.tabs.map((t) => t.label)).toEqual(["Founder", "My page", "My day"]);
    expect(menuFor(owner).find((h) => h.key === "business")!.tabs.some((t) => t.href === "/business/founder")).toBe(false);
  });
  it("leaves the GM's and staff's Home as it was", () => {
    expect(menuFor(gm).find((h) => h.key === "home")!.tabs.map((t) => t.href)).toEqual(["/me", "/focus"]);
    expect(menuFor([{ role: "CSR", branch_id: "b1" }]).find((h) => h.key === "home")!.tabs.map((t) => t.href)).toEqual(["/me"]);
  });
});
