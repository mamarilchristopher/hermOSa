// update-0120 (CHRIS Dec 4): down payment services are named "Downpayment: <Service>" so they are easy to find,
// and the no-commission rule of update-0119 still applies to them. All people, services and amounts are DEMO fixtures.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isDpService, previewCommission } from "../../src/lib/commission";
import { sortServices } from "../../src/lib/serviceOrder";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, staff: Person;
let ana: string, bea: string, FV: string, org: string, oldDp: string, offDp: string, before: string;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const lines = async (id: string) => (await db.sql("SELECT role FROM public.commission_lines WHERE service_log_id = $1", [id])).rows;
const svc = async (name: string, active = true) =>
  (await db.sql(`INSERT INTO public.services (organization_id, name, active, created_by) VALUES ($1, $2, $3, $4) RETURNING id`,
    [org, name, active, owner.appUserId])).rows[0].id as string;
const run = async (apply: boolean) => (await db.sql("SELECT * FROM private.dp_names_0120($1)", [apply])).rows as { service: string | null; new_name: string | null; result: string }[];
const nameOf = async (id: string) => (await db.sql("SELECT name, active FROM public.services WHERE id = $1", [id])).rows[0];

beforeAll(async () => {
  db = await TestDb.create();
  FV = db.branches.FAIRVIEW;
  owner = await db.person("Owner", [["OWNER", null]]);
  staff = await db.person("Fairview Staff", [["CLINICIAN", "FAIRVIEW"]]);
  ana = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Ana", "CMA", true, staff.appUserId, true])).id;
  bea = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Bea", "CMA", true, null, true])).id;
  org = (await db.sql("SELECT id FROM public.organizations LIMIT 1")).rows[0].id;
  // Start from a database with no down payment service named the new way.
  await db.sql("DELETE FROM public.services WHERE private.is_dp_service(name) AND NOT EXISTS (SELECT 1 FROM public.service_logs g WHERE g.service_id = services.id)");
  oldDp = await svc("Hiko DP");
  offDp = await svc("DEMO Gluta Down Payment", false);
  await svc("DEMO Diamond Peel");
  const r = await db.rpc(staff, "aal1", "log_visit", [FV, today(), oldDp, 50_000, "SOLO", ana, null, null, null, "PAID", false]);
  expect(r).toMatchObject({ ok: true });
  before = r.id;
}, 60_000);
afterAll(async () => db?.close());

describe("down payment services are named \"Downpayment: <Service>\" (update-0120)", () => {
  it("looking first changes nothing", async () => {
    const rows = await run(false);
    expect(rows.find((x) => x.service === "Hiko DP")).toMatchObject({ new_name: "Downpayment: Hiko", result: "WOULD BE RENAMED" });
    expect(await nameOf(oldDp)).toEqual({ name: "Hiko DP", active: true });
  });

  it("renames every down payment service, keeps other services and past entries", async () => {
    const rows = await run(true);
    expect(rows.find((x) => x.service === "Hiko DP")).toMatchObject({ new_name: "Downpayment: Hiko", result: "RENAMED" });
    expect(await nameOf(oldDp)).toEqual({ name: "Downpayment: Hiko", active: true });
    expect(await nameOf(offDp)).toEqual({ name: "Downpayment: DEMO Gluta", active: false }); // a switched-off one stays off
    expect((await db.sql("SELECT count(*)::int n FROM public.services WHERE name = 'DEMO Diamond Peel'")).rows[0].n).toBe(1);
    // The entry logged before the rename is still on the same service, now shown with the new name.
    expect((await db.sql("SELECT s.name FROM public.service_logs l JOIN public.services s ON s.id = l.service_id WHERE l.id = $1", [before])).rows[0].name).toBe("Downpayment: Hiko");
  });

  it("the renamed service still earns no commission, on the form and in the database", async () => {
    for (const n of ["Downpayment: Hiko", "Downpayment: DEMO Gluta", "downpayment: ultra vlift"]) {
      expect(isDpService(n), n).toBe(true);
      expect((await db.sql("SELECT private.is_dp_service($1) d", [n])).rows[0].d, n).toBe(true);
    }
    expect(previewCommission(100_000, "LEAD", null, null, isDpService("Downpayment: Hiko")).total).toBe(0);
    const r = await db.rpc(staff, "aal1", "log_visit", [FV, today(), oldDp, 100_000, "LEAD", ana, bea, null, null, "PAID", false]);
    expect(r).toMatchObject({ ok: true });
    expect(await lines(r.id)).toEqual([]);
    expect((await db.sql("SELECT commission_type t, assistant_id a FROM public.service_logs WHERE id = $1", [r.id])).rows[0]).toEqual({ t: "NONCOMMI", a: null });
  });

  it("running it again changes nothing", async () => {
    const rows = await run(true);
    expect(rows.filter((x) => !x.result.startsWith("ALREADY NAMED"))).toEqual([]);
  });

  it("with no Hiko down payment service at all, it adds one, switched on", async () => {
    await db.sql("UPDATE public.services SET name = 'DEMO Old Hiko Reservation' WHERE id = $1", [oldDp]);
    const rows = await run(true);
    expect(rows.find((x) => x.new_name === "Downpayment: Hiko")?.result).toMatch(/^ADDED/);
    expect((await db.sql("SELECT active, price_cents, commission_cents FROM public.services WHERE name = 'Downpayment: Hiko'")).rows).toEqual([{ active: true, price_cents: null, commission_cents: null }]);
  });

  it("the Add a service list shows them right after the top sellers", () => {
    const got = sortServices([{ name: "Diamond Peel" }, { name: "Downpayment: Hiko" }, { name: "Hiko Pro" }, { name: "Hiko Deluxe" }]).map((x) => x.name);
    expect(got).toEqual(["Hiko Deluxe", "Downpayment: Hiko", "Hiko Pro", "Diamond Peel"]);
  });
});
