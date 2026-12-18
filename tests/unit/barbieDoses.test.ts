import { describe, expect, it } from "vitest";
import { barbieDoseFor, isBarbieTrio } from "../../src/lib/barbieDoses";

const items = [
  { id: "trio", name: "Barbie Arms Trio", active: true },
  { id: "all", name: "Barbie Arms Trio (All Doses)", active: true },
  { id: "d2", name: "Barbie Arms Trio 2nd dose", active: true },
  { id: "d3", name: "Barbie Arms Trio 3rd dose", active: true },
];

describe("Barbie Arms Trio sessions 2 and 3 (v1.20.1)", () => {
  it("knows the Trio item only", () => {
    expect(isBarbieTrio("Barbie Arms Trio")).toBe(true);
    expect(isBarbieTrio(" barbie arm trio ")).toBe(true);
    expect(isBarbieTrio("Barbie Arms Trio (All Doses)")).toBe(false);
    expect(isBarbieTrio("Barbie Arms Trio 2nd dose")).toBe(false);
  });
  it("swaps session 2 / 3 to the dose items, leaves session 1 and other services alone", () => {
    expect(barbieDoseFor("Barbie Arms Trio", 2, items)).toBe("d2");
    expect(barbieDoseFor("Barbie Arms Trio", 3, items)).toBe("d3");
    expect(barbieDoseFor("Barbie Arms Trio", 1, items)).toBeNull();
    expect(barbieDoseFor("Barbie Arms Trio (All Doses)", 2, items)).toBeNull();
    expect(barbieDoseFor("Hiko Deluxe", 2, items)).toBeNull();
  });
  it("skips switched-off dose items", () => {
    expect(barbieDoseFor("Barbie Arms Trio", 2, items.map((i) => (i.id === "d2" ? { ...i, active: false } : i)))).toBeNull();
  });
});
