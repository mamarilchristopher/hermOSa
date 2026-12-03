// update-0107 (speed): the faster read rules must give exactly the same answers as the old ones. All data is DEMO.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Person, TestDb, type Aal } from "./harness";

let db: TestDb;
const people: Record<string, Person> = {};
let branchIds: (string | null)[] = [];
let employeeIds: string[] = [];

// Every role list a read rule passes to has_role, plus single roles.
const ROLE_SETS = [
  ["OWNER"], ["FINANCE"], ["MANAGER"], ["CASHIER"], ["CLINICIAN"], ["HR"], ["AUDITOR"], ["CSR"], ["MARKETING"], ["INVENTORY"],
  ["OWNER", "MANAGER"], ["OWNER", "FINANCE", "AUDITOR", "MANAGER"], ["OWNER", "FINANCE", "MANAGER", "HR", "AUDITOR"],
  ["OWNER", "FINANCE", "MANAGER", "CASHIER", "CLINICIAN", "HR", "AUDITOR"], ["MANAGER", "CLINICIAN", "CASHIER"],
];

beforeAll(async () => {
  db = await TestDb.create();
  // a closed clinic and the head office, so the CLINICIAN "any open clinic" rule is tested on both sides of the line
  const { rows: closed } = await db.sql(`INSERT INTO public.branches (organization_id, code, name, kind, active) VALUES
    ('00000000-0000-4000-8000-000000000001', 'CLOSED_DEMO', 'Closed demo clinic', 'CLINIC', false) RETURNING id`);
  db.branches.CLOSED_DEMO = closed[0].id;
  const { rows } = await db.sql("SELECT id FROM public.branches");
  branchIds = [...rows.map((r) => r.id as string), null, randomUUID()];
  people.owner = await db.person("Owner", [["OWNER", null]]);
  people.gm = await db.person("GM", [["MANAGER", null]]);
  people.mgrQc = await db.person("Branch Manager", [["MANAGER", "QC_MAIN"]]);
  people.cma = await db.person("Clinician", [["CLINICIAN", "FAIRVIEW"]]);
  people.cmaClosed = await db.person("Clinician closed", [["CLINICIAN", "CLOSED_DEMO"]]);
  people.cashierCsr = await db.person("Cashier CSR", [["CASHIER", "MARIKINA"], ["CSR", null]]);
  people.finance = await db.person("Finance", [["FINANCE", null], ["HR", "STA_MARIA"]]);
  people.auditor = await db.person("Auditor", [["AUDITOR", "HQ"]]);
  people.revoked = await db.person("Revoked", [["MANAGER", "QC_MAIN"]]);
  await db.sql("UPDATE public.role_grants SET revoked_at = now() WHERE user_id = $1", [people.revoked.appUserId]);
  people.inactive = await db.person("Inactive", [["OWNER", null]]);
  await db.sql("UPDATE public.app_users SET active = false WHERE id = $1", [people.inactive.appUserId]);
  people.none = await db.person("No role");
  await db.timeIn(people.cma, "MARIKINA"); // update-0116: a Fairview clinician working at Marikina today
  // employees at each clinic, for the schedule rule
  for (const code of ["QC_MAIN", "FAIRVIEW", "MARIKINA", "STA_MARIA"]) {
    const { rows: e } = await db.sql(`INSERT INTO public.employees (organization_id, branch_id, full_name, created_by)
      VALUES ('00000000-0000-4000-8000-000000000001', $1, $2, $3) RETURNING id`, [db.branches[code], `DEMO Staff ${code}`, people.owner.appUserId]);
    employeeIds.push(e[0].id);
  }
}, 120_000);
afterAll(async () => db?.close());

async function compare(p: Person | null, aal: Aal) {
  const { rows } = await db.as(p, aal, `
    SELECT r.roles, b.id AS branch,
      private.has_role(r.roles, b.id) AS old,
      coalesce(private.has_role_global(r.roles) OR b.id = ANY (private.role_branch_ids(r.roles)), false) AS new
    FROM unnest($1::text[]) WITH ORDINALITY AS rs(j, n)
    CROSS JOIN LATERAL (SELECT ARRAY(SELECT json_array_elements_text(rs.j::json)) AS roles) r
    CROSS JOIN unnest($2::uuid[]) AS b(id)`, [ROLE_SETS.map((r) => JSON.stringify(r)), branchIds]);
  return rows.filter((r) => r.old !== r.new);
}

describe("update-0107 faster access checks", () => {
  for (const aal of ["aal1", "aal2"] as Aal[]) {
    it(`has_role_global + role_branch_ids = has_role for every person, role list and branch (${aal})`, async () => {
      for (const [name, p] of Object.entries(people)) expect([name, await compare(p, aal)]).toEqual([name, []]);
      expect(await compare(null, aal)).toEqual([]); // signed out / no account
    });
  }

  it("the same answers while a PIN is set but not entered yet, and after it is entered", async () => {
    const owner = people.owner, gm = people.gm;
    gm.sessionId = randomUUID();
    expect((await db.rpc(owner, "aal2", "set_staff_pin", [gm.appUserId, "4821"])).state).toBe("SET");
    expect(await compare(gm, "aal1")).toEqual([]);
    const { rows } = await db.as(gm, "aal1", "SELECT private.has_role(ARRAY['MANAGER'], NULL) AS ok");
    expect(rows[0].ok).toBe(false); // the PIN step really is blocking here
    await db.rpc(gm, "aal1", "verify_my_pin", ["4821"]);
    expect(await compare(gm, "aal1")).toEqual([]);
  });

  it("schedulable_employee_ids() lists exactly the employees can_schedule() allows", async () => {
    for (const [name, p] of Object.entries(people)) {
      const { rows } = await db.as(p, "aal2", `
        SELECT e AS id, private.can_schedule(e) AS old, e = ANY (private.schedulable_employee_ids()) AS new FROM unnest($1::uuid[]) e`, [employeeIds]);
      expect([name, rows.filter((r) => r.old !== r.new)]).toEqual([name, []]);
    }
  });

  it("the Bookings read rule: can_see_bookings(b) = the spelled-out form (update-0116: today's time-in branch)", async () => {
    for (const [name, p] of Object.entries(people)) {
      // Today's time-in branches (time_in_branches itself isn't callable by signed-in users).
      const { rows: t } = await db.sql(`SELECT coalesce(array_agg(DISTINCT tp.branch_id), '{}') ids FROM public.time_punches tp
        JOIN public.employees e ON e.id = tp.employee_id WHERE e.app_user_id = $1 AND tp.kind = 'IN'
          AND tp.work_date = (now() AT TIME ZONE 'Asia/Manila')::date`, [p.appUserId]);
      const { rows } = await db.as(p, "aal2", `
        SELECT b AS id, private.can_see_bookings(b) AS old,
          coalesce(private.can_book() OR private.is_management(private.current_user_id())
            OR b = ANY ($2::uuid[]) OR b = ANY (private.role_branch_ids(ARRAY['MANAGER'])), false) AS new
        FROM unnest($1::uuid[]) b`, [branchIds.filter(Boolean), t[0].ids]);
      expect([name, rows.filter((r) => r.old !== r.new)]).toEqual([name, []]);
    }
  });
});
