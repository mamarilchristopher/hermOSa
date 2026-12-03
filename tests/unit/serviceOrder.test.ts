import { expect, it } from "vitest";
import { sortServices } from "../../src/lib/serviceOrder";
it("lists the top sellers first, then CHRIS's price-list order; new ones after, A to Z", () => {
  const got = sortServices([{ name: "Zeta New" }, { name: "Barbie Arms Trio" }, { name: "hiko pro" }, { name: "Alpha New" }, { name: "Hiko Deluxe" }, { name: "Ultra VLift" }, { name: "Fillers" }]);
  expect(got.map((x) => x.name)).toEqual(["Hiko Deluxe", "Ultra VLift", "Barbie Arms Trio", "hiko pro", "Fillers", "Alpha New", "Zeta New"]);
});
it("lists down payment services right after the top sellers (update-0120)", () => {
  const got = sortServices([{ name: "Zeta New" }, { name: "Downpayment: Ultra VLift" }, { name: "Hiko Pro" }, { name: "Downpayment: Hiko" }, { name: "Lemon Bottle Face" }, { name: "Hiko Deluxe" }, { name: "Diamond Peel" }]);
  expect(got.map((x) => x.name)).toEqual(["Hiko Deluxe", "Lemon Bottle Face", "Downpayment: Hiko", "Downpayment: Ultra VLift", "Hiko Pro", "Diamond Peel", "Zeta New"]);
});
