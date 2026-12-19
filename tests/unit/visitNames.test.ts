import { expect, it } from "vitest";
import { visitNames, visitActor } from "../../src/lib/visitNames";

it("resolves self and colleagues without attributing an unknown update to the viewer", () => {
  const viewer = { user_id: "a", display_name: " Mira Sol " };
  const names = visitNames([{ id: "b", name: "Ma. Bea Luna" }], viewer);
  expect([names.a, names.b, names.c].map(visitActor)).toEqual(["Mira", "Bea", "Staff"]);
  expect(visitNames(null, viewer)).toEqual({ a: "Mira Sol" });
});
