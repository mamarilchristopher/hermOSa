import { describe, expect, it } from "vitest";
import { followUpGcText } from "../../src/lib/followupGc";

const branches = [
  { id: "m", code: "MARIKINA", name: "Marikina" },
  { id: "q", code: "QC_MAIN", name: "Quezon City Main (Sikatuna)" },
  { id: "f", code: "FAIRVIEW", name: "Fairview" },
];

describe("followUpGcText", () => {
  it("lists every unresponsive client by branch in the GC order, with greeting and thanks", () => {
    const t = followUpGcText([
      { client_name: "Shelley Reyes", contact: null, services: "Hiko Deluxe", appointment_date: "2026-11-26", branch_id: "m" },
      { client_name: "Pazzi Rach", contact: "09681370217", services: "Hiko Deluxe", appointment_date: "2026-11-26", branch_id: "q" },
    ], branches);
    expect(t).toBe([
      "Hi guys, here are unresponsive clients as of today, please do a followup:", "",
      "MAIN", "----------", "09681370217 Pazzi Rach", "Hiko Deluxe · was booked 11/26/26", "----------", "",
      "MARIKINA", "----------", "no number Shelley Reyes", "Hiko Deluxe · was booked 11/26/26", "----------", "",
      "Thanks",
    ].join("\n"));
  });
});
