import { describe, expect, it } from "vitest";
import { sortBranchDays } from "../../src/lib/insights";

describe("sortBranchDays (v1.19.1, CHRIS: Main, FV, SMB, MK)", () => {
  it("puts branch order first, then the oldest day", () => {
    const list = [
      { code: "STA_MARIA", name: "Sta. Maria Bulacan", date: "2026-12-09" },
      { code: "MARIKINA", name: "Marikina", date: "2026-12-01" },
      { code: "QC_MAIN", name: "Quezon City Main", date: "2026-12-10" },
      { code: "FAIRVIEW", name: "Fairview", date: "2026-12-11" },
      { code: "QC_MAIN", name: "Quezon City Main", date: "2026-12-08" },
    ];
    expect(sortBranchDays(list).map((x) => `${x.code} ${x.date}`)).toEqual([
      "QC_MAIN 2026-12-08", "QC_MAIN 2026-12-10", "FAIRVIEW 2026-12-11", "STA_MARIA 2026-12-09", "MARIKINA 2026-12-01",
    ]);
  });
});
