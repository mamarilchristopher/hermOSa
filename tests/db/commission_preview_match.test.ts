// Audit 2 (Dec 3): the commission the entry form SHOWS (previewCommission in src/lib/commission.ts) must be the commission
// the database STORES, to the centavo, for every kind of service and amount. All data is DEMO.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isDpService, previewCommission, type CommissionType } from "../../src/lib/commission";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, staff: Person;
let ana: string, bea: string;
type Svc = { id: string; name: string; price: number | null; fixed: number | null };
const services: Svc[] = [];

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());

// Small fixed-seed generator so a failure can be repeated.
let seed = 20261203;
const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };

beforeAll(async () => {
  db = await TestDb.create();
  owner = await db.person("Owner", [["OWNER", null]]);
  staff = await db.person("Fairview Staff", [["CLINICIAN", "FAIRVIEW"]]);
  const add = async (name: string) => {
    const r = await db.rpc(owner, "aal2", "save_employee", [null, db.branches.FAIRVIEW, name, "Therapist", true, null, true]);
    expect(r.ok).toBe(true);
    return r.id as string;
  };
  ana = await add("DEMO Ana");
  bea = await add("DEMO Bea");
  const org = (await db.sql("SELECT id FROM public.organizations LIMIT 1")).rows[0].id;
  // Every pricing shape the app has: no price, priced, priced with a set commission, and ₱0 package sessions with a set commission.
  // update-0119: the last two are down payment services (no commission whatever their price list says).
  const shapes: Array<[number | null, number | null, string?]> = [
    [null, null], [899900, null], [899900, 45000], [1399900, 70000], [250000, 12500], [149900, 7500], [0, 45000], [null, 20000], [0, null], [33300, 1667],
    [null, null, "DEMO Hiko DP"], [50000, 2500, "DEMO Promo Down Payment"],
  ];
  for (const [price, fixed, dpName] of shapes) {
    const name = dpName ?? `DEMO Shape ${services.length}`;
    const id = (await db.sql(
      `INSERT INTO public.services (organization_id, name, price_cents, commission_cents, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [org, name, price, fixed, owner.appUserId])).rows[0].id;
    services.push({ id, name, price, fixed });
  }
}, 60_000);
afterAll(async () => db?.close());

describe("the commission shown on the form is the commission stored", () => {
  it("matches to the centavo for every pricing shape, split and amount (700 entries)", async () => {
    const types: CommissionType[] = ["SOLO", "LEAD", "ASSIST", "NONCOMMI"];
    const mismatches: string[] = [];
    let n = 0;
    for (const s of services) {
      const p = s.price ?? 500000;
      const amounts = new Set<number>([0, 1, 9, 10, 99, 100, 101, 333300, 99999, p - 1, p, p + 1, Math.floor(p / 2), p * 2]);
      amounts.delete(-1);
      while (amounts.size < 15) amounts.add(rnd(2_000_000));
      for (const paid of amounts) {
        for (const type of types) {
          const r = await db.rpc(staff, "aal1", "log_service",
            [db.branches.FAIRVIEW, today(), s.id, paid, type, ana, type === "LEAD" || type === "ASSIST" ? bea : null, null, null]);
          expect(r, `log_service ${paid} ${type}`).toMatchObject({ ok: true });
          const rows = (await db.sql("SELECT role, amount_cents::int AS c, employee_id FROM public.commission_lines WHERE service_log_id = $1", [r.id])).rows;
          const got = { lead: 0, assist: 0, solo: 0 };
          for (const x of rows) got[x.role.toLowerCase() as "lead" | "assist" | "solo"] += x.c;
          const want = previewCommission(paid, type, s.fixed, s.price, isDpService(s.name));
          if (got.lead !== want.lead || got.assist !== want.assist || got.solo !== want.solo
            || got.lead + got.assist + got.solo !== want.total) {
            mismatches.push(`price ${s.price} set ${s.fixed} paid ${paid} ${type}: form ${JSON.stringify(want)} stored ${JSON.stringify(got)}`);
          }
          // The person entering "ASSIST" is stored as the assistant, the partner as the lead.
          if (type === "ASSIST" && rows.length && !isDpService(s.name)) expect(rows.find((x) => x.role === "ASSIST")?.employee_id).toBe(ana);
          n++;
        }
      }
    }
    expect(n).toBeGreaterThanOrEqual(700);
    expect(mismatches).toEqual([]);
  }, 120_000);
});
