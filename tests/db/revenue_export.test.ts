// update-0127 (v1.15.0): nightly sales export for Eustaril Pulse (ROAS per branch). DEMO fixtures only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, gm: Person, staff: Person;
let emp: string, hiko: string, meds: string;
const ORG = "00000000-0000-4000-8000-000000000001";

beforeAll(async () => {
  db = await TestDb.create();
  owner = await db.person("Owner", [["OWNER", null]]);
  gm = await db.person("General Manager", [["MANAGER", null]]);
  staff = await db.person("Fairview Staff", [["CLINICIAN", "FAIRVIEW"]]);
  emp = (await db.rpc(owner, "aal2", "save_employee", [null, db.branches.FAIRVIEW, "DEMO Ana", "CMA", true, staff.appUserId, true])).id;
  hiko = (await db.rpc(owner, "aal2", "save_service", [null, "DEMO Hiko", 899900, 45000, true])).id;
  meds = (await db.rpc(owner, "aal2", "save_service", [null, "DEMO Meds", 50000, 0, true])).id;
  // Declared daily totals (historical_sales) through the normal owner entry.
  await db.sql("UPDATE public.organizations SET require_second_signoff = false");
  const daily = (list: [string, number][]) => JSON.stringify(list.map(([date, cents]) => ({ date, cents })));
  for (const [code, list] of [
    ["QC_MAIN", [["2024-11-30", 111100], ["2024-12-01", 250000], ["2026-10-31", 300050], ["2026-11-01", 999900]]],
    ["MARIKINA", [["2025-06-15", 120000]]],
  ] as [string, [string, number][]][]) {
    expect((await db.rpc(owner, "aal2", "record_daily_sales", [db.branches[code], daily(list), "Daily sales"])).ok).toBe(true);
  }
}, 60_000);
afterAll(async () => db?.close());

async function log(o: { branch: string; date: string; cents: number; state?: string; kind?: string; svc?: string; merged?: string; platform?: string }) {
  let booking: string | null = null;
  if (o.platform) {
    booking = (await db.sql(
      `INSERT INTO public.bookings (organization_id, client_name, platform, services, appointment_date, branch_id, created_by)
       VALUES ($1, 'DEMO Booked', $2, 'Hiko', $3, $4, $5) RETURNING id`, [ORG, o.platform, o.date, db.branches[o.branch], owner.appUserId])).rows[0].id;
  }
  const { rows } = await db.sql(
    `INSERT INTO public.service_logs (organization_id, branch_id, service_date, service_id, amount_paid_cents, commission_type, performer_id,
       rate_bp, lead_share_bp, created_by, state, visit_kind, client_name, merged_into, booking_id)
     VALUES ($1, $2, $3, $4, $5, 'SOLO', $6, 500, 6000, $7, $8, $9, 'DEMO Client', $10, $11) RETURNING id`,
    [ORG, db.branches[o.branch], o.date, o.svc ?? hiko, o.cents, emp, owner.appUserId, o.state ?? "APPROVED", o.kind ?? "PAID", o.merged ?? null, booking]);
  return rows[0].id as string;
}

type Row = [string, string, number, number | null, number | null, number | null, string];
const rowsOf = async (to: string) =>
  (await db.sql("SELECT private.revenue_rows_json($1, $2) AS r", [ORG, to])).rows[0].r as Row[];

describe("revenue rows", () => {
  beforeAll(async () => {
    const main = await log({ branch: "FAIRVIEW", date: "2026-11-02", cents: 899900 });
    await log({ branch: "FAIRVIEW", date: "2026-11-02", cents: 50000, svc: meds, merged: main });
    await log({ branch: "FAIRVIEW", date: "2026-11-02", cents: 120000, state: "PENDING" });
    await log({ branch: "FAIRVIEW", date: "2026-11-02", cents: 70000, state: "REJECTED" });
    await log({ branch: "FAIRVIEW", date: "2026-11-02", cents: 0, kind: "BACKJOB" });
    const ad = await log({ branch: "STA_MARIA", date: "2026-11-03", cents: 1399900, platform: "FACEBOOK" });
    await db.sql("INSERT INTO public.service_log_sources (service_log_id, organization_id, source) VALUES ($1, $2, 'AD')", [ad, ORG]);
    await log({ branch: "STA_MARIA", date: "2026-11-03", cents: 250000, platform: "FACEBOOK" });
    await log({ branch: "STA_MARIA", date: "2026-11-03", cents: 100000, platform: "INSTAGRAM" });
    await log({ branch: "STA_MARIA", date: "2026-11-03", cents: 30000, platform: "WALK_IN" });
  });

  it("one row per day per clinic branch from 2024-12-01, zeros on quiet days, in branch order", async () => {
    const r = await rowsOf("2026-11-03");
    const days = (Date.parse("2026-11-03") - Date.parse("2024-12-01")) / 86_400_000 + 1;
    expect(r.length).toBe(days * 4);
    expect(r.slice(0, 4).map((x) => x[1])).toEqual(["QC_MAIN", "FAIRVIEW", "STA_MARIA", "MARIKINA"]);
    expect(r[0]).toEqual(["2024-12-01", "QC_MAIN", 2500, null, null, null, "historical"]); // 2024-11-30 is before the range
    expect(r.find((x) => x[0] === "2025-06-15" && x[1] === "MARIKINA")).toEqual(["2025-06-15", "MARIKINA", 1200, null, null, null, "historical"]);
    expect(r.find((x) => x[0] === "2025-06-15" && x[1] === "FAIRVIEW")).toEqual(["2025-06-15", "FAIRVIEW", 0, null, null, null, "historical"]);
    expect(r.find((x) => x[0] === "2026-10-31" && x[1] === "QC_MAIN")).toEqual(["2026-10-31", "QC_MAIN", 3000.5, null, null, null, "historical"]);
    expect(r.some((x) => x[1] === "HQ" || x[1] === "WFH")).toBe(false);
  });

  it("from 2026-11-01 only approved paid Service log lines count; merged lines add money but not a line", async () => {
    const r = await rowsOf("2026-11-03");
    // QC Main's typed 2026-11-01 total is ignored: from Nov 1 the Service log is the source.
    expect(r.find((x) => x[0] === "2026-11-01" && x[1] === "QC_MAIN")).toEqual(["2026-11-01", "QC_MAIN", 0, 0, 0, 0, "service_log"]);
    expect(r.find((x) => x[0] === "2026-11-02" && x[1] === "FAIRVIEW")).toEqual(["2026-11-02", "FAIRVIEW", 9499, 1, 0, 0, "service_log"]);
  });

  it("ad-sourced and Facebook/Instagram booking revenue", async () => {
    const r = await rowsOf("2026-11-03");
    expect(r.find((x) => x[0] === "2026-11-03" && x[1] === "STA_MARIA")).toEqual(["2026-11-03", "STA_MARIA", 17799, 4, 13999, 17499, "service_log"]);
  });

  it("no personal data: only dates, branch codes, amounts, counts and the basis", async () => {
    const text = JSON.stringify(await rowsOf("2026-11-03"));
    expect(text).not.toContain("DEMO");
  });
});

describe("Sync now, reports and status", () => {
  it("only owners (with 2-step sign-in) get the rows; each call logs a run", async () => {
    expect(await db.rpc(gm, "aal1", "revenue_export_rows", [])).toMatchObject({ ok: false });
    expect(await db.rpc(staff, "aal1", "revenue_export_rows", [])).toMatchObject({ ok: false });
    expect(await db.rpc(owner, "aal1", "revenue_export_rows", [])).toMatchObject({ ok: false });
    const r = await db.rpc(owner, "aal2", "revenue_export_rows", []);
    expect(r.ok).toBe(true);
    const today = (await db.sql("SELECT ((now() AT TIME ZONE 'Asia/Manila')::date)::text AS d")).rows[0].d;
    expect(r.through).toBe(today);
    expect(r.rows.at(-1)[0]).toBe(today);
    expect(await db.rpc(gm, "aal1", "revenue_export_report", [r.run, true, 10, "nope", null])).toEqual({ ok: false, error: "FORBIDDEN" });
    expect(await db.rpc(owner, "aal2", "revenue_export_report", [r.run, true, r.rows.length, null, null])).toEqual({ ok: true });
    expect(await db.rpc(owner, "aal2", "revenue_export_report", [r.run, false, 0, "again", null])).toEqual({ ok: false }); // finished runs stay
    const s = await db.rpc(owner, "aal2", "revenue_export_status", []);
    expect(s).toMatchObject({ ok: true, scheduled: false });
    expect(s.runs[0]).toMatchObject({ kind: "MANUAL", ok: true, rows: r.rows.length, note: null });
    expect(await db.rpc(gm, "aal1", "revenue_export_status", [])).toEqual({ ok: false, error: "FORBIDDEN" });
  });

  it("nightly: without pg_net the run is logged as failed; the app reports back with the shared secret", async () => {
    await db.sql("SELECT private.revenue_export_nightly()");
    const { rows } = await db.sql("SELECT id, kind, ok, note, through::text t FROM private.revenue_export_runs ORDER BY started_at DESC LIMIT 1");
    expect(rows[0]).toMatchObject({ kind: "NIGHTLY", ok: false });
    expect(rows[0].note).toMatch(/pg_net/);
    const yesterday = (await db.sql("SELECT ((now() AT TIME ZONE 'Asia/Manila')::date - 1)::text AS d")).rows[0].d;
    expect(rows[0].t).toBe(yesterday);
    const secret = (await db.sql("SELECT value FROM private.app_settings WHERE key = 'push_secret'")).rows[0].value;
    const run = (await db.sql(`INSERT INTO private.revenue_export_runs (organization_id, kind, through) VALUES ($1, 'NIGHTLY', '2026-12-09') RETURNING id`, [ORG])).rows[0].id;
    const anon = async (sec: string) => (await db.as(null, "aal1", "SELECT public.revenue_export_report($1, true, 5, 'ok', $2) AS r", [run, sec])).rows[0].r;
    expect(await anon("wrong")).toEqual({ ok: false, error: "FORBIDDEN" });
    expect(await anon(secret)).toEqual({ ok: true });
  });

  it("signed-in people can't read the run log or call the private functions", async () => {
    await expect(db.as(owner, "aal2", "SELECT * FROM private.revenue_export_runs")).rejects.toThrow();
    await expect(db.as(owner, "aal2", "SELECT private.revenue_rows_json($1, '2026-11-03')", [ORG])).rejects.toThrow();
    await expect(db.as(owner, "aal2", "SELECT private.revenue_export_nightly()")).rejects.toThrow();
  });

  it("the export address follows the app's own address", async () => {
    const { rows } = await db.sql("SELECT value FROM private.app_settings WHERE key = 'revenue_export_url'");
    expect(rows[0].value).toBe("https://hermosaos.com/api/exports/revenue");
  });
});
