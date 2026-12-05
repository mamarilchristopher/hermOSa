// update-0118: bookings tagged with the Facebook ad the client messaged from. DEMO fixtures only (no real clients).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Person, TestDb } from "./harness";

let db: TestDb;
let csr: Person, cma: Person, owner: Person;
let secret: string;
const QC = "103117851723422", FV = "101404945363588";
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const chat = (page: string, psid: string, ad: string, name: string | null, at = new Date().toISOString(), sec = secret) =>
  db.as(null, "aal1", "SELECT public.record_ad_chat($1, $2, $3, $4, $5, $6, $7) r", [sec, page, psid, ad, `DEMO ad ${ad}`, name, at]).then((x) => x.rows[0].r);
const book = async (client: string, branch: string) => {
  const r = await db.rpc(csr, "aal1", "save_booking", [null, client, null, "FACEBOOK", "Hiko", today(), null, db.branches[branch], null, null, false, null, null]);
  expect(r.ok).toBe(true);
  return r.id as string;
};
const adOf = async (id: string) => (await db.sql("SELECT ad_id FROM public.bookings WHERE id = $1", [id])).rows[0].ad_id;

beforeAll(async () => {
  db = await TestDb.create();
  owner = await db.person("Owner", [["OWNER", null]]);
  csr = await db.person("Csr", [["CSR", null]]);
  cma = await db.person("Fairview CMA", [["CLINICIAN", "FAIRVIEW"]]);
  secret = (await db.sql("SELECT value FROM private.app_settings WHERE key = 'push_secret'")).rows[0].value;
}, 60_000);
afterAll(async () => db?.close());

describe("ad tagging", () => {
  it("only the app (with the shared secret) records chats, and only for Hermosa pages", async () => {
    expect(await chat(QC, "P0", "AD0", "DEMO Nobody", undefined, "wrong")).toMatchObject({ ok: false, error: "FORBIDDEN" });
    expect(await chat("999", "P0", "AD0", "DEMO Nobody")).toMatchObject({ ok: false, error: "BAD_REQUEST" });
  });

  it("a booking saved after the chat gets the ad (same name, same-branch chat first)", async () => {
    expect(await chat(FV, "P1", "AD1", "DEMO Maria Santos", new Date(Date.now() - 3600_000).toISOString())).toMatchObject({ ok: true });
    expect(await chat(QC, "P1q", "AD9", "DEMO Maria Santos", new Date(Date.now() - 7200_000).toISOString())).toMatchObject({ ok: true });
    expect(await adOf(await book("demo maria  santos", "FAIRVIEW"))).toBe("AD1");
    expect(await adOf(await book("DEMO Someone Else", "FAIRVIEW"))).toBeNull();
  });

  it("a booking saved before the chat is tagged when the chat arrives; an ad already set stays", async () => {
    const id = await book("DEMO Ana Reyes", "QC_MAIN");
    expect(await adOf(id)).toBeNull();
    expect(await chat(QC, "P2", "AD2", "DEMO Ana Reyes")).toMatchObject({ ok: true, tagged: 1 });
    expect(await adOf(id)).toBe("AD2");
    await chat(QC, "P2b", "AD3", "DEMO Ana Reyes");
    expect(await adOf(id)).toBe("AD2");
  });

  it("a partial name tags only when it has 2+ words and just one chat fits; one word never does", async () => {
    await chat(QC, "P5", "AD5", "DEMO Liza Mae Cruz");
    await chat(QC, "P6", "AD6", "DEMO Liza Gomez");
    expect(await adOf(await book("DEMO Liza", "QC_MAIN"))).toBeNull(); // 2 chats fit
    expect(await adOf(await book("Liza Mae", "QC_MAIN"))).toBe("AD5"); // the only fit
    await chat(QC, "P7", "AD7", "Joy");
    expect(await adOf(await book("DEMO Joy Ann", "QC_MAIN"))).toBeNull(); // the shorter name is one word
  });

  it("chats older than 30 days don't count", async () => {
    await chat(QC, "P3", "AD4", "DEMO Old Client", new Date(Date.now() - 40 * 86400_000).toISOString());
    expect(await adOf(await book("DEMO Old Client", "QC_MAIN"))).toBeNull();
  });

  it("bookers and management read ad chats; clinic staff don't", async () => {
    const n = async (p: Person, aal: "aal1" | "aal2") => (await db.as(p, aal, "SELECT count(*)::int n FROM public.ad_chats")).rows[0].n;
    expect(await n(csr, "aal1")).toBeGreaterThan(0);
    expect(await n(owner, "aal2")).toBeGreaterThan(0);
    expect(await n(cma, "aal1")).toBe(0);
  });
});
