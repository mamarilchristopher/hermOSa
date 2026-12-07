import { describe, expect, it } from "vitest";
import { groupByDay, type LogRow } from "../../src/app/sales/log/group";

const r = (id: string, date: string, branch: string, cents: number, state = "APPROVED"): LogRow =>
  ({ id, log_no: null, service_date: date, branch_id: branch, client_name: "DEMO", amount_paid_cents: cents, state, session_no: 1, created_at: "", services: null });

describe("sales log grouping", () => {
  it("groups by service date, newest first; approved make the total, waiting counted apart, rejected dropped", () => {
    const d = groupByDay([r("1", "2026-12-05", "qc", 100_00), r("2", "2026-12-06", "fv", 300_00), r("3", "2026-12-06", "qc", 200_00),
      r("4", "2026-12-06", "qc", 50_00, "PENDING"), r("5", "2026-12-06", "qc", 999_00, "REJECTED")]);
    expect(d.map((x) => x.date)).toEqual(["2026-12-06", "2026-12-05"]);
    expect(d[0]).toMatchObject({ approved: 500_00, waiting: 50_00 });
    expect(d[0].entries.length).toBe(3);
    expect(d[0].byBranch).toEqual([{ id: "fv", approved: 300_00 }, { id: "qc", approved: 200_00 }]);
  });
});
