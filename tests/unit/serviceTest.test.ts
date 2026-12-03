import { expect, it } from "vitest";
import { testResult, testProblems, TEST_OK } from "../../src/lib/serviceTest";
import { isTestService, sortServices } from "../../src/lib/serviceOrder";
const full = [{ kind: "BEFORE" }, { kind: "AFTER" }, { kind: "WAIVER" }, { kind: "WAIVER" }];
it("passes a complete Solo test for commission-based staff", () => {
  expect(testResult({ kind: "PAID", cents: 10000, type: "SOLO", eligible: true, photos: full, photosDue: false })).toBe(TEST_OK);
});
it("passes for non-commission staff whatever the type", () => {
  expect(testResult({ kind: "PAID", cents: 10000, type: "SOLO", eligible: false, photos: full, photosDue: false })).toBe(TEST_OK);
  expect(testResult({ kind: "PAID", cents: 10000, type: "NONCOMMI", eligible: false, photos: full, photosDue: false })).toBe(TEST_OK);
});
it("lists what's missing", () => {
  expect(testProblems({ kind: "PAID", cents: 5000, type: "LEAD", eligible: true, photos: [{ kind: "WAIVER" }], photosDue: false }))
    .toEqual(["enter 100 as the amount paid", "add a before photo", "add an after photo", "add both waiver pages"]);
});
it("TEST Service is recognised (the Service lists leave it out since v0.103.3)", () => {
  expect(sortServices([{ name: "TEST Service" }, { name: "Hiko Deluxe" }])[0].name).toBe("Hiko Deluxe");
  expect(isTestService("Test service")).toBe(true);
  expect(isTestService("Hiko Deluxe")).toBe(false);
});
it("passes with an assistant too", () => {
  expect(testResult({ kind: "PAID", cents: 10000, type: "LEAD", eligible: true, photos: full, photosDue: false })).toBe(TEST_OK);
});
