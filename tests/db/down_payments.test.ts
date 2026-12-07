// update-0123 (CHRIS Dec 7): one "Downpayment" item with "Down payment for"; the client's unused DP comes off their later
// bill (any service), the DP is declared on its own day, the service day declares bill minus DP, and the commission is
// on the full bill. All people, services and amounts are DEMO fixtures.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dpKey } from "../../src/lib/downPayments";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, staff: Person, other: Person;
let ana: string, bea: string, FV: string, org: string, hiko: string, vlift: string, oldDp: string, generic: string;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const lines = async (id: string) =>
  (await db.sql("SELECT role, amount_cents::int AS c FROM public.commission_lines WHERE service_log_id = $1 ORDER BY role DESC", [id])).rows;
const visit = async (who: Person, svc: string, cents: number, client: string, opts: { date?: string; type?: string; emp?: string; partner?: string | null; note?: string | null } = {}) => {
  const folder = randomUUID();
  const list = ["WAIVER", "WAIVER", "BEFORE", "AFTER"].map((k) => ({ kind: k, path: `${FV}/${folder}/${k.toLowerCase()}-${randomUUID()}.jpg`, thumb: null }));
  return db.rpc(who, "aal1", "log_client_visit", [FV, opts.date ?? today(), svc, cents, opts.type ?? "SOLO", opts.emp ?? ana, opts.partner ?? null, null,
    "PAID", true, client, opts.note ?? null, folder, JSON.stringify(list), false]);
};
const open = async (who: Person) => (await db.rpc(who, "aal1", "open_down_payments", [])) as { id: string; client: string; cents: number; for_name: string | null }[];

beforeAll(async () => {
  db = await TestDb.create();
  FV = db.branches.FAIRVIEW;
  owner = await db.person("Owner", [["OWNER", null]]);
  staff = await db.person("Fairview Staff", [["CLINICIAN", "FAIRVIEW"]]);
  other = await db.person("Fairview Other", [["CLINICIAN", "FAIRVIEW"]]);
  ana = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Ana", "CMA", true, staff.appUserId, true])).id;
  bea = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Bea", "CMA", true, other.appUserId, true])).id;
  org = (await db.sql("SELECT id FROM public.organizations LIMIT 1")).rows[0].id;
  hiko = (await db.rpc(owner, "aal2", "save_service", [null, "DEMO Hiko Deluxe", 899900, 45000, true])).id; // set ₱450
  vlift = (await db.rpc(owner, "aal2", "save_service", [null, "DEMO Ultra V Lift", 500000, null, true])).id; // 5%
  oldDp = (await db.rpc(owner, "aal2", "save_service", [null, "Downpayment: Hiko", null, null, true])).id;
  // The migration ran on an empty database; run its set-up again now that there is an owner and services.
  await db.sql("SELECT * FROM private.down_payments_0123()");
  generic = (await db.sql("SELECT id FROM public.services WHERE name = 'Downpayment' AND active")).rows[0]?.id;
}, 60_000);
afterAll(async () => db?.close());

describe("one Downpayment item (update-0123)", () => {
  it("adds 'Downpayment' and switches the old 'Downpayment: Hiko' off for new entries", async () => {
    expect(generic).toBeTruthy();
    expect((await db.sql("SELECT active FROM public.services WHERE id = $1", [oldDp])).rows[0].active).toBe(false);
    // Running it again changes nothing.
    const again = (await db.sql("SELECT * FROM private.down_payments_0123()")).rows;
    expect(again.find((r) => r.step === 1).result).toBe("ALREADY THERE");
    expect(again.filter((r) => r.step === 2)).toEqual([]);
  });

  it("the app and the database agree on what counts as the same client", async () => {
    for (const n of ["Ma. Cruz", "MA CRUZ", "José Rizal", "Niña  Dela Peña", "ana-marie o'neil", "  Bea  "]) {
      expect((await db.sql("SELECT private.dp_name_key($1) k", [n])).rows[0].k, n).toBe(dpKey(n));
    }
    expect(dpKey("Ma. Cruz")).toBe(dpKey("ma cruz"));
  });

  it("CHRIS's flow: ₱1,000 DP for Hiko Deluxe, then the client switches to Ultra V Lift: ₱4,000 paid that day, commission on ₱5,000", async () => {
    const dpDay = addDays(today(), -3);
    const dp = await visit(staff, generic, 100_000, "DEMO Liza Cruz", { date: dpDay });
    expect(dp).toMatchObject({ ok: true });
    expect(await lines(dp.id)).toEqual([]); // a DP earns no commission (update-0119)
    expect(await db.rpc(staff, "aal1", "record_down_payment", [dp.id, hiko])).toMatchObject({ ok: true, for: "DEMO Hiko Deluxe" });
    // A DP can't be "for" another DP item.
    expect(await db.rpc(staff, "aal1", "record_down_payment", [dp.id, generic])).toMatchObject({ ok: false, error: "UNKNOWN_SERVICE" });

    const o = await open(other);
    expect(o).toEqual([expect.objectContaining({ id: dp.id, client: "DEMO Liza Cruz", cents: 100_000, for_name: "DEMO Hiko Deluxe" })]);

    // Service day: bill ₱5,000, DP ₱1,000 off, ₱4,000 paid today (the app sends the amount and the price note).
    const sale = await visit(other, vlift, 400_000, "demo liza  cruz", { emp: bea, type: "LEAD", partner: ana, note: "After ₱1,000 DP" });
    expect(sale).toMatchObject({ ok: true });
    expect(await lines(sale.id)).toEqual([{ role: "LEAD", c: 12_000 }, { role: "ASSIST", c: 8_000 }]); // 5% of ₱4,000 before
    const r = await db.rpc(other, "aal1", "apply_down_payments", [sale.id, [dp.id]]);
    expect(r).toMatchObject({ ok: true, dp_cents: 100_000, bill_cents: 500_000, commission_cents: 25_000 });
    expect(await lines(sale.id)).toEqual([{ role: "LEAD", c: 15_000 }, { role: "ASSIST", c: 10_000 }]); // 5% of ₱5,000, 60/40
    // Sales: the DP day keeps ₱1,000, the service day ₱4,000.
    const amts = (await db.sql("SELECT service_date::text d, amount_paid_cents::int a FROM public.service_logs WHERE id = ANY($1) ORDER BY service_date", [[dp.id, sale.id]])).rows;
    expect(amts).toEqual([{ d: dpDay, a: 100_000 }, { d: today(), a: 400_000 }]);
    // Used: no longer offered, can't be used twice, and the page sees the link both ways.
    expect(await open(other)).toEqual([]);
    const again = await visit(other, vlift, 400_000, "DEMO Liza Cruz", { emp: bea, note: "After DP" });
    expect(await db.rpc(other, "aal1", "apply_down_payments", [again.id, [dp.id]])).toMatchObject({ ok: false, error: "DP_NOT_USABLE" });
    const links = await db.rpc(other, "aal1", "down_payment_links", [[sale.id]]);
    expect(links).toEqual([expect.objectContaining({ dp_id: dp.id, used_id: sale.id, dp_cents: 100_000, for_name: "DEMO Hiko Deluxe" })]);
  });

  it("set commission stays when the bill is the full price: Hiko Deluxe ₱8,999 with a ₱500 DP pays the set ₱450", async () => {
    const dp = await visit(staff, generic, 50_000, "DEMO Mara Reyes", { date: addDays(today(), -1) });
    const sale = await visit(staff, hiko, 849_900, "DEMO Mara Reyes", { note: "After ₱500 DP" });
    expect(await lines(sale.id)).toEqual([{ role: "SOLO", c: 42_495 }]); // discounted rule before the DP is applied
    expect(await db.rpc(staff, "aal1", "apply_down_payments", [sale.id, [dp.id]])).toMatchObject({ ok: true, bill_cents: 899_900, commission_cents: 45_000 });
    expect(await lines(sale.id)).toEqual([{ role: "SOLO", c: 45_000 }]);
  });

  it("only the same client's DP, paid on or before the service day, by whoever logged the sale (or management)", async () => {
    const dp = await visit(staff, generic, 50_000, "DEMO Nina Santos");
    const wrong = await visit(staff, vlift, 450_000, "DEMO Someone Else", { note: "After DP" });
    expect(await db.rpc(staff, "aal1", "apply_down_payments", [wrong.id, [dp.id]])).toMatchObject({ ok: false, error: "DP_NOT_USABLE" });
    const early = await visit(staff, vlift, 450_000, "DEMO Nina Santos", { date: addDays(today(), -2), note: "After DP" });
    expect(await db.rpc(staff, "aal1", "apply_down_payments", [early.id, [dp.id]])).toMatchObject({ ok: false, error: "DP_NOT_USABLE" });
    const sale = await visit(staff, vlift, 450_000, "DEMO Nina Santos", { note: "After DP" });
    expect(await db.rpc(other, "aal1", "apply_down_payments", [sale.id, [dp.id]])).toMatchObject({ ok: false, error: "NOT_ALLOWED" });
    // A DP can't be taken off another DP.
    const dp2 = await visit(staff, generic, 20_000, "DEMO Nina Santos");
    expect(await db.rpc(staff, "aal1", "apply_down_payments", [dp2.id, [dp.id]])).toMatchObject({ ok: false, error: "NOT_A_SALE" });
    expect(await db.rpc(owner, "aal2", "apply_down_payments", [sale.id, [dp.id, dp2.id]])).toMatchObject({ ok: true, dp_cents: 70_000, bill_cents: 520_000, commission_cents: 26_000 });
  });

  it("a removed sale gives the DP back; management can mark an old DP as used", async () => {
    const dp = await visit(staff, generic, 30_000, "DEMO Joy Lim");
    const sale = await visit(staff, vlift, 470_000, "DEMO Joy Lim", { note: "After DP" });
    expect((await db.rpc(staff, "aal1", "apply_down_payments", [sale.id, [dp.id]])).ok).toBe(true);
    expect((await open(staff)).some((x) => x.id === dp.id)).toBe(false);
    expect((await db.rpc(owner, "aal2", "decide_service_log", [sale.id, false, "DEMO wrong client"])).ok).toBe(true);
    expect((await open(staff)).some((x) => x.id === dp.id)).toBe(true);
    expect(await db.rpc(staff, "aal1", "settle_down_payment", [dp.id, "Paid on paper"])).toMatchObject({ ok: false, error: "NOT_ALLOWED" });
    expect(await db.rpc(owner, "aal2", "settle_down_payment", [dp.id, "Paid on paper"])).toMatchObject({ ok: true });
    expect((await open(staff)).some((x) => x.id === dp.id)).toBe(false);
  });

  it("old DPs: one already settled by a 'Balance after DP' entry is matched; others stay open", async () => {
    await db.sql("UPDATE public.services SET active = true WHERE id = $1", [oldDp]);
    const settled = await visit(staff, oldDp, 50_000, "DEMO Old Client", { date: addDays(today(), -5) });
    const bal = await visit(staff, hiko, 849_900, "DEMO Old Client", { date: addDays(today(), -2), note: "Balance after DP" });
    expect((await db.rpc(staff, "aal1", "set_after_dp", [bal.id, true])).ok).toBe(true);
    const still = await visit(staff, oldDp, 50_000, "DEMO Waiting Client", { date: addDays(today(), -4) });
    const out = (await db.sql("SELECT * FROM private.down_payments_0123()")).rows;
    expect(out.some((r) => r.step === 2 && r.item === "Downpayment: Hiko")).toBe(true);
    expect(out.some((r) => r.step === 3 && String(r.item).startsWith("DEMO Old Client"))).toBe(true);
    expect(out.some((r) => r.step === 4 && String(r.item).startsWith("DEMO Waiting Client"))).toBe(true);
    const ids = (await open(staff)).map((x) => x.id);
    expect(ids).toContain(still.id);
    expect(ids).not.toContain(settled.id);
  });
});
