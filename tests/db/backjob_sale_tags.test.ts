// update-0125 (CHRIS Dec 9): owners and the GM tag a sale as a backjob with a short reason; the sale's Lead / Solo is
// notified; the case moves through handling stages and counts each return visit. All people and services are DEMO fixtures.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Person, TestDb } from "./harness";

let db: TestDb;
let owner: Person, gm: Person, staff: Person, other: Person;
let ana: string, bea: string, FV: string, hiko: string;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const visit = async (who: Person, client: string, kind: "PAID" | "BACKJOB", date: string, cents = 899900) => {
  const folder = randomUUID();
  const list = ["WAIVER", "WAIVER", "BEFORE", "AFTER"].map((k) => ({ kind: k, path: `${FV}/${folder}/${k.toLowerCase()}-${randomUUID()}.jpg`, thumb: null }));
  return db.rpc(who, "aal2", "log_client_visit", [FV, date, hiko, kind === "PAID" ? cents : 0, "SOLO", ana, null, null,
    kind, true, client, null, folder, JSON.stringify(list), false]);
};
const notes = async (user: string) =>
  (await db.sql("SELECT title, body, link FROM public.notifications WHERE user_id = $1 AND kind = 'BACKJOB' ORDER BY created_at", [user])).rows;
const events = async (c: string) =>
  (await db.sql("SELECT kind, stage, visit_date::text AS d, refund_cents::int AS r, service_log_id FROM public.backjob_case_events WHERE case_id = $1 ORDER BY created_at, id", [c])).rows;

beforeAll(async () => {
  db = await TestDb.create();
  FV = db.branches.FAIRVIEW;
  owner = await db.person("Owner", [["OWNER", null]]);
  gm = await db.person("Geraldine GM", [["MANAGER", null]]);
  staff = await db.person("Fairview Staff", [["CLINICIAN", "FAIRVIEW"]]);
  other = await db.person("Fairview Other", [["CLINICIAN", "FAIRVIEW"]]);
  ana = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Ana", "CMA", true, staff.appUserId, true])).id;
  bea = (await db.rpc(owner, "aal2", "save_employee", [null, FV, "DEMO Bea", "CMA", true, other.appUserId, true])).id;
  hiko = (await db.rpc(owner, "aal2", "save_service", [null, "DEMO Hiko Deluxe", 899900, 45000, true])).id;
}, 60_000);
afterAll(async () => db?.close());

describe("tag a sale as a backjob (update-0125)", () => {
  let sale: string, caseId: string;

  it("the GM tags Ana's Hiko sale with a reason; Ana is told and sees it, Bea doesn't", async () => {
    const r = await visit(owner, "DEMO Maria Cruz", "PAID", addDays(today(), -10));
    expect(r.ok).toBe(true);
    sale = r.id;
    // Reason and a short note are both required; staff can't tag.
    expect((await db.rpc(gm, "aal2", "tag_sale_backjob", [sale, "", "uneven brows"])).error).toBe("BAD_REASON");
    expect((await db.rpc(gm, "aal2", "tag_sale_backjob", [sale, "UNEVEN", " "])).error).toBe("NOTE_REQUIRED");
    expect((await db.rpc(staff, "aal2", "tag_sale_backjob", [sale, "UNEVEN", "uneven"])).error).toBe("NOT_ALLOWED");

    const t = await db.rpc(gm, "aal2", "tag_sale_backjob", [sale, "uneven", "  Left side  lower,  client messaged on FB "]);
    expect(t).toMatchObject({ ok: true, joined: false, staff: ana });
    caseId = t.case;
    const c = (await db.sql("SELECT status, source, reason, note, staff_id, original_log_id FROM public.backjob_cases WHERE id = $1", [caseId])).rows[0];
    expect(c).toMatchObject({ status: "OPEN", source: "SALE", reason: "UNEVEN", note: "Left side lower, client messaged on FB", staff_id: ana, original_log_id: sale });
    expect((await db.rpc(gm, "aal2", "tag_sale_backjob", [sale, "UNEVEN", "again"])).error).toBe("ALREADY_TAGGED");

    const n = await notes(staff.appUserId);
    expect(n).toHaveLength(1);
    expect(n[0].title).toBe("Backjob: DEMO Maria Cruz");
    expect(n[0].body).toContain("DEMO Geraldine GM tagged your DEMO Hiko Deluxe for DEMO Maria Cruz");
    expect(n[0].body).toContain("Uneven / not symmetric - Left side lower");
    expect(n[0].link).toContain(`entry=${sale}`);
    expect(await notes(other.appUserId)).toHaveLength(0);

    expect((await db.as(staff, "aal2", "SELECT id FROM public.backjob_cases")).rows.map((x) => x.id)).toEqual([caseId]);
    expect((await db.as(other, "aal2", "SELECT id FROM public.backjob_cases")).rows).toEqual([]);
    expect((await db.as(staff, "aal2", "SELECT kind FROM public.backjob_case_events")).rows.map((x) => x.kind)).toEqual(["TAGGED"]);
    expect((await db.as(other, "aal2", "SELECT kind FROM public.backjob_case_events")).rows).toEqual([]);
    // Commission on the tagged sale is not touched (CHRIS: track only for now).
    expect((await db.sql("SELECT sum(amount_cents)::int AS c FROM public.commission_lines WHERE service_log_id = $1", [sale])).rows[0].c).toBe(45000);
  });

  it("stages: asked to visit, then each return is a numbered visit (Backjob entry or logged on the case)", async () => {
    expect((await db.rpc(gm, "aal2", "backjob_case_stage", [caseId, "ASKED_TO_VISIT", "Called her, coming Sat", null, null])).ok).toBe(true);
    // The client comes back: the Backjob entry joins the same case as visit 1 (the app tags it right after saving).
    const bj = await visit(staff, "Demo  maria cruz", "BACKJOB", addDays(today(), -2));
    expect(bj.ok).toBe(true);
    const tg = await db.rpc(staff, "aal2", "tag_backjob", [bj.id, null, "UNEVEN", null, null]);
    expect(tg.case).toBe(caseId);
    expect((await db.sql("SELECT status FROM public.backjob_cases WHERE id = $1", [caseId])).rows[0].status).toBe("RETURNED");
    // Visit 2 logged on the case (no Service log entry, e.g. a check by the doctor).
    expect((await db.rpc(gm, "aal2", "backjob_case_stage", [caseId, "RETURNED", "Checked, still uneven", null, addDays(today(), -1)])).ok).toBe(true);
    expect((await db.rpc(gm, "aal2", "backjob_case_stage", [caseId, "RETURNED", null, null, addDays(today(), 1)])).error).toBe("BAD_DATE");
    expect((await db.rpc(gm, "aal2", "backjob_case_stage", [caseId, "REFERRED_DOCTOR", "Dr. to check", null, null])).ok).toBe(true);
    const ev = await events(caseId);
    expect(ev.map((e) => `${e.kind}:${e.stage ?? e.d}`)).toEqual(["TAGGED:UNEVEN", "STAGE:ASKED_TO_VISIT", `RETURN:${addDays(today(), -2)}`, `RETURN:${addDays(today(), -1)}`, "STAGE:REFERRED_DOCTOR"]);
    expect(ev[2].service_log_id).toBe(bj.id);
    // Re-tagging the same Backjob entry doesn't add another visit.
    await db.rpc(gm, "aal2", "tag_backjob", [bj.id, null, "SWELLING", null, null]);
    expect((await events(caseId)).filter((e) => e.kind === "RETURN")).toHaveLength(2);
    // A case the client came back for can't be untagged (close it instead).
    expect((await db.rpc(gm, "aal2", "untag_sale_backjob", [caseId])).error).toBe("HAS_VISITS");
  });

  it("refund with quitclaim needs the amount and a note; closing tells Ana", async () => {
    expect((await db.rpc(gm, "aal2", "backjob_case_stage", [caseId, "REFUND_QUITCLAIM", "Half refunded, quitclaim signed", null, null])).error).toBe("INVALID_AMOUNT");
    expect((await db.rpc(gm, "aal2", "backjob_case_stage", [caseId, "REFUND_QUITCLAIM", "", 450000, null])).error).toBe("RESOLUTION_REQUIRED");
    expect((await db.rpc(staff, "aal2", "backjob_case_stage", [caseId, "RESOLVED", "ok fine", null, null])).error).toBe("NOT_ALLOWED");
    expect((await db.rpc(gm, "aal2", "backjob_case_stage", [caseId, "REFUND_QUITCLAIM", "Half refunded, quitclaim signed", 450000, null])).ok).toBe(true);
    const c = (await db.sql("SELECT status, refund_cents::int AS r, closed_on IS NOT NULL AS closed FROM public.backjob_cases WHERE id = $1", [caseId])).rows[0];
    expect(c).toEqual({ status: "REFUND_QUITCLAIM", r: 450000, closed: true });
    const n = await notes(staff.appUserId);
    expect(n.at(-1).title).toBe("Backjob closed: DEMO Maria Cruz");
    expect(n.at(-1).body).toContain("Refund with quitclaim. Half refunded, quitclaim signed.");
    // Closed: the sale can be tagged again for a new issue.
    expect((await db.rpc(gm, "aal2", "tag_sale_backjob", [sale, "FADED", "Faded after 2 weeks"])).ok).toBe(true);
  });

  it("a Backjob entry that comes first opens the case and tells the Lead / Solo once; tagging the sale then joins it", async () => {
    const s = await visit(owner, "DEMO Liza Reyes", "PAID", addDays(today(), -20));
    const bj = await visit(staff, "DEMO Liza Reyes", "BACKJOB", addDays(today(), -3));
    const tg = await db.rpc(staff, "aal2", "tag_backjob", [bj.id, null, "THREAD", null, null]);
    expect(tg.ok).toBe(true);
    expect((await notes(staff.appUserId)).filter((x) => x.title === "Backjob: DEMO Liza Reyes")).toHaveLength(0); // own backjob: no self-notice
    const j = await db.rpc(gm, "aal2", "tag_sale_backjob", [s.id, "THREAD", "Thread showing near ear"]);
    expect(j).toMatchObject({ ok: true, joined: true, case: tg.case });
    expect((await events(tg.case)).map((e) => e.kind)).toEqual(["RETURN", "TAGGED"]);
  });

  it("a mistaken tag is removed while the client hasn't come back; the old app's call still works", async () => {
    const s = await visit(owner, "DEMO Joy Santos", "PAID", addDays(today(), -5));
    const t = await db.rpc(gm, "aal2", "tag_sale_backjob", [s.id, "OTHER", "Wrong client, sorry"]);
    expect((await db.rpc(staff, "aal2", "untag_sale_backjob", [t.case])).error).toBe("NOT_ALLOWED");
    expect((await db.rpc(gm, "aal2", "untag_sale_backjob", [t.case])).ok).toBe(true);
    expect((await db.sql("SELECT count(*)::int AS n FROM public.backjob_cases WHERE id = $1", [t.case])).rows[0].n).toBe(0);

    const s2 = await visit(owner, "DEMO Kim Lim", "PAID", addDays(today(), -5));
    const t2 = await db.rpc(owner, "aal2", "tag_sale_backjob", [s2.id, "SWELLING", "Swollen 3 days"]);
    expect((await db.rpc(owner, "aal2", "update_backjob_case", [t2.case, "IN_PROGRESS", null, null])).status).toBe("RETURNED");
    expect((await db.rpc(owner, "aal2", "update_backjob_case", [t2.case, "QUITCLAIM", "Signed", null])).ok).toBe(true);
  });

  it("running update-0125 again changes nothing", async () => {
    const before = (await db.sql("SELECT (SELECT count(*) FROM public.backjob_case_events)::int AS e, (SELECT count(*) FROM public.backjob_cases)::int AS c")).rows[0];
    await db.sql(readFileSync(join(__dirname, "../../supabase/migrations/20261208000125_backjob_sale_tags.sql"), "utf8"));
    expect((await db.sql("SELECT (SELECT count(*) FROM public.backjob_case_events)::int AS e, (SELECT count(*) FROM public.backjob_cases)::int AS c")).rows[0]).toEqual(before);
  });
});
