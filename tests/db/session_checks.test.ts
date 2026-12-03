// update-0117 (audit AUD-01): the "management" and "any active role" checks need a complete session
// (PIN entered when the person has one, 2-step sign-in for owners, Finance and HR). All data is DEMO.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, gm: Person, gmPin: Person, cma: Person, cmaPin: Person, csr: Person;
let service: string, expense: string, booking: string;

const count = async (p: Person, aal: "aal1" | "aal2", table: string) =>
  (await db.as(p, aal, `SELECT count(*)::int n FROM public.${table}`)).rows[0].n as number;

beforeAll(async () => {
  db = await TestDb.create();
  owner = await db.person("Owner", [["OWNER", null]]);
  gm = await db.person("General Manager", [["MANAGER", null]]);
  gmPin = await db.person("GM With Pin", [["MANAGER", null]]);
  cma = await db.person("QC Staff", [["CLINICIAN", "QC_MAIN"]]);
  cmaPin = await db.person("QC Staff With Pin", [["CLINICIAN", "QC_MAIN"]]);
  csr = await db.person("Csr", [["CSR", null]]);
  expect((await db.rpc(owner, "aal2", "set_staff_pin", [gmPin.appUserId, "4821"])).state).toBe("SET");
  expect((await db.rpc(owner, "aal2", "set_staff_pin", [cmaPin.appUserId, "7410"])).state).toBe("SET");
  await db.sql("SELECT private.seed_expense_categories()");
  const org = (await db.sql("SELECT id FROM public.organizations LIMIT 1")).rows[0].id;
  const cat = (await db.sql("SELECT id FROM public.expense_categories WHERE name = 'Rent'")).rows[0].id;
  expense = (await db.sql(
    `INSERT INTO public.expenses (organization_id, category_id, amount_cents, description, spent_on, created_by)
     VALUES ($1, $2, 100000, 'DEMO rent', '2026-12-01', $3) RETURNING id`, [org, cat, owner.appUserId])).rows[0].id;
  service = (await db.sql(
    `INSERT INTO public.services (organization_id, name, price_cents, created_by) VALUES ($1, 'DEMO Service', 100000, $2) RETURNING id`,
    [org, owner.appUserId])).rows[0].id;
  booking = (await db.sql(
    `INSERT INTO public.bookings (organization_id, client_name, contact, services, appointment_date, branch_id, created_by)
     VALUES ($1, 'DEMO Client', '0900-000-0000', 'DEMO Service', (now() AT TIME ZONE 'Asia/Manila')::date, $2, $3) RETURNING id`,
    [org, db.branches.QC_MAIN, owner.appUserId])).rows[0].id;
}, 60_000);
afterAll(async () => db?.close());

describe("complete-session checks (update-0117)", () => {
  it("an owner with the password only (no 2-step) reads no management data", async () => {
    expect(await count(owner, "aal1", "expenses")).toBe(0);
    expect(await count(owner, "aal1", "bookings")).toBe(0);
    expect(await count(owner, "aal2", "expenses")).toBe(1);
    expect(await count(owner, "aal2", "bookings")).toBe(1);
  });

  it("an owner with the password only cannot run management actions", async () => {
    expect((await db.rpc(owner, "aal1", "set_service_cost", [service, 5000])).ok).toBe(false);
    expect((await db.rpc(owner, "aal1", "void_expense", [expense, "DEMO"])).ok).toBe(false);
    expect((await db.sql("SELECT cost_cents, (SELECT voided_at FROM public.expenses WHERE id = $2) v FROM public.services WHERE id = $1", [service, expense])).rows[0])
      .toMatchObject({ cost_cents: null, v: null });
    expect(await db.rpc(owner, "aal2", "set_service_cost", [service, 5000])).toMatchObject({ ok: true });
  });

  it("a GM with a PIN that is not entered yet is treated the same, and gets everything back after entering it", async () => {
    expect(await count(gmPin, "aal1", "expenses")).toBe(0);
    expect(await count(gmPin, "aal1", "bookings")).toBe(0);
    expect((await db.rpc(gmPin, "aal1", "set_service_cost", [service, 7000])).ok).toBe(false);
    expect((await db.rpc(gmPin, "aal1", "verify_my_pin", ["4821"])).state).toBe("VERIFIED");
    expect(await count(gmPin, "aal1", "expenses")).toBe(1);
    expect(await count(gmPin, "aal1", "bookings")).toBe(1);
    expect(await db.rpc(gmPin, "aal1", "set_service_cost", [service, 7000])).toMatchObject({ ok: true });
    // A new sign-in needs the PIN again.
    expect(await count({ ...gmPin, sessionId: randomUUID() }, "aal1", "expenses")).toBe(0);
  });

  it("a GM without a PIN and a CSR are not affected", async () => {
    expect(await count(gm, "aal1", "expenses")).toBe(1);
    expect(await count(gm, "aal1", "bookings")).toBe(1);
    expect(await count(csr, "aal1", "bookings")).toBe(1);
  });

  it("clinic staff with a PIN not entered see no bookings and no client folders; without a PIN nothing changes", async () => {
    await db.sql("CREATE OR REPLACE FUNCTION private.time_in_branches(p_emp uuid, p_date date) RETURNS uuid[] LANGUAGE sql STABLE AS $$ SELECT ARRAY[$1]::uuid[] $$".replace("$1", `'${db.branches.QC_MAIN}'`));
    expect(await count(cma, "aal1", "bookings")).toBe(1);
    expect(await count(cmaPin, "aal1", "bookings")).toBe(0);
    expect((await db.as(cmaPin, "aal1", "SELECT private.can_see_archive($1) a, private.can_see_social() s", [db.branches.QC_MAIN])).rows[0]).toEqual({ a: false, s: false });
    expect((await db.as(cma, "aal1", "SELECT private.can_see_archive($1) a, private.can_see_social() s", [db.branches.QC_MAIN])).rows[0]).toEqual({ a: true, s: true });
    expect((await db.rpc(cmaPin, "aal1", "verify_my_pin", ["7410"])).state).toBe("VERIFIED");
    expect(await count(cmaPin, "aal1", "bookings")).toBe(1);
  });

  it("asking about ANOTHER person is unchanged: an owner still counts as management to everyone else", async () => {
    // The CMA's session asks whether the owner (not signed in here, so no 2-step in this session) is management.
    expect((await db.as(cma, "aal1", "SELECT private.is_management($1) m", [owner.appUserId])).rows[0].m).toBe(true);
    expect((await db.as(cma, "aal1", "SELECT private.is_management($1) m", [gmPin.appUserId])).rows[0].m).toBe(true);
    expect((await db.as(cma, "aal1", "SELECT private.is_management($1) m", [cma.appUserId])).rows[0].m).toBe(false);
    // With no signed-in person at all (database jobs), the answer is the plain one too.
    expect((await db.sql("SELECT private.is_management($1) m", [owner.appUserId])).rows[0].m).toBe(true);
  });
});
