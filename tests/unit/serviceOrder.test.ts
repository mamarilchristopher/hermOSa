import { expect, it } from "vitest";
import { sortServices } from "../../src/lib/serviceOrder";
it("lists the top sellers first, then CHRIS's price-list order; new ones after, A to Z", () => {
  const got = sortServices([{ name: "Zeta New" }, { name: "Barbie Arms Trio" }, { name: "hiko pro" }, { name: "Alpha New" }, { name: "Hiko Deluxe" }, { name: "Ultra VLift" }, { name: "Fillers" }]);
  expect(got.map((x) => x.name)).toEqual(["Hiko Deluxe", "Ultra VLift", "Barbie Arms Trio", "hiko pro", "Fillers", "Alpha New", "Zeta New"]);
});
