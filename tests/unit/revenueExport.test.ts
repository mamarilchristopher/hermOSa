// v1.15.0 (update-0127): Eustaril Pulse Sheet export. DEMO data; Google is a fake fetch.
import { generateKeyPairSync, createVerify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseServiceAccount, replaceTab, signedAssertion } from "../../src/lib/googleSheets";
import { exportConfig, manilaStamp, REVENUE_HEADER, revenueValues, writeRevenue } from "../../src/lib/revenueExport";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const SA = { type: "service_account", client_email: "pulse-export@demo-project.iam.gserviceaccount.com", private_key: pem, token_uri: "https://oauth2.googleapis.com/token" };
const ENV = { GOOGLE_SA_JSON: JSON.stringify(SA), REVENUE_SHEET_ID: "DEMO_SHEET_ID" };

type Call = { url: string; method: string; body: any };
function fakeGoogle(tabs: { title: string; rows: number; cols?: number }[], fail?: (url: string) => number | null) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const raw = typeof init.body === "string" ? init.body : "";
    calls.push({ url, method, body: url.includes("oauth2") ? Object.fromEntries(new URLSearchParams(raw)) : raw ? JSON.parse(raw) : null });
    const st = fail?.(url);
    if (st) return new Response(JSON.stringify({ error: { message: "The caller does not have permission" } }), { status: st });
    if (url.includes("oauth2")) return new Response(JSON.stringify({ access_token: "tok" }));
    if (method === "GET") return new Response(JSON.stringify({ sheets: tabs.map((t, i) => ({ properties: { sheetId: i + 7, title: t.title, gridProperties: { rowCount: t.rows, columnCount: t.cols ?? 26 } } })) }));
    return new Response("{}");
  }) as unknown as typeof fetch;
  return { f, calls };
}
const rows = [
  ["2024-12-01", "QC_MAIN", 2500, null, null, null, "historical"],
  ["2026-11-03", "STA_MARIA", "17799.00", 4, "13999.00", "17499.00", "service_log"],
];

describe("service account sign-in", () => {
  it("reads the pasted JSON key, and refuses anything else", () => {
    expect(parseServiceAccount(JSON.stringify(SA))?.client_email).toBe(SA.client_email);
    expect(parseServiceAccount("not json")).toBeNull();
    expect(parseServiceAccount(JSON.stringify({ client_email: "x" }))).toBeNull();
    expect(parseServiceAccount(undefined)).toBeNull();
  });

  it("signs an RS256 JWT for the Sheets scope that Google can check with the public key", async () => {
    const jwt = await signedAssertion(SA, 1_800_000_000);
    const [h, c, s] = jwt.split(".");
    const claims = JSON.parse(Buffer.from(c, "base64url").toString());
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
    expect(claims).toEqual({ iss: SA.client_email, scope: "https://www.googleapis.com/auth/spreadsheets", aud: SA.token_uri, iat: 1_800_000_000, exp: 1_800_003_600 });
    expect(createVerify("RSA-SHA256").update(`${h}.${c}`).verify(publicKey, Buffer.from(s, "base64url"))).toBe(true);
  });

  it("also works when the key's line breaks were pasted as \\n text", async () => {
    const flat = { ...SA, private_key: pem.replace(/\n/g, "\\n") };
    await expect(signedAssertion(flat)).resolves.toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
  });
});

describe("rows", () => {
  it("adds the exact header and updated_at; blanks stay blank", () => {
    const v = revenueValues(rows, "2026-12-11T02:00:04+08:00")!;
    expect(v[0]).toEqual(["date", "branch_code", "revenue", "paid_lines", "ad_sourced_revenue", "fb_ig_booking_revenue", "basis", "updated_at"]);
    expect(REVENUE_HEADER.join(" | ")).toBe("date | branch_code | revenue | paid_lines | ad_sourced_revenue | fb_ig_booking_revenue | basis | updated_at");
    expect(v[1]).toEqual(["2024-12-01", "QC_MAIN", 2500, null, null, null, "historical", "2026-12-11T02:00:04+08:00"]);
    expect(v[2]).toEqual(["2026-11-03", "STA_MARIA", 17799, 4, 13999, 17499, "service_log", "2026-12-11T02:00:04+08:00"]);
  });

  it("refuses anything that isn't the expected shape (so nothing else can reach the Sheet)", () => {
    for (const bad of [null, {}, [["2026-11-03", "STA_MARIA", 1, 1, 1, 1]], [["2026-11-03", "Juan Cruz", 1, 1, 1, 1, "service_log"]],
      [["03/11/2026", "QC_MAIN", 1, 1, 1, 1, "service_log"]], [["2026-11-03", "QC_MAIN", "abc", 1, 1, 1, "service_log"]], [["2026-11-03", "QC_MAIN", 1, 1, 1, 1, "other"]]]) {
      expect(revenueValues(bad, "x")).toBeNull();
    }
  });

  it("stamps Manila time", () => {
    expect(manilaStamp(new Date("2026-12-10T18:00:04Z"))).toBe("2026-12-11T02:00:04+08:00");
  });
});

describe("writing the Sheet", () => {
  it("not set up: says which Cloudflare secret is missing", async () => {
    expect(exportConfig({})).toMatchObject({ ready: false, missing: ["GOOGLE_SA_JSON", "REVENUE_SHEET_ID"], tab: "hermosa_revenue_daily" });
    expect(await writeRevenue(rows, fakeGoogle([]).f, { REVENUE_SHEET_ID: "x" })).toEqual({ ok: false, error: "Not set up yet: Cloudflare secret GOOGLE_SA_JSON missing." });
  });

  it("first run makes the tab, writes header + rows, and clears nothing it didn't write", async () => {
    const g = fakeGoogle([{ title: "EROS revenue", rows: 1000 }]);
    expect(await writeRevenue(rows, g.f, ENV)).toEqual({ ok: true, rows: 2 });
    expect(g.calls.map((c) => `${c.method} ${decodeURIComponent(c.url.replace(/^https:\/\/[^/]+/, ""))}`)).toEqual([
      "POST /token",
      "GET /v4/spreadsheets/DEMO_SHEET_ID?fields=sheets.properties(sheetId,title,gridProperties)",
      "POST /v4/spreadsheets/DEMO_SHEET_ID:batchUpdate",
      "PUT /v4/spreadsheets/DEMO_SHEET_ID/values/'hermosa_revenue_daily'!A1:H3?valueInputOption=RAW",
      "POST /v4/spreadsheets/DEMO_SHEET_ID/values/'hermosa_revenue_daily'!A4:H53:clear",
    ]);
    expect(g.calls[0].body.grant_type).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
    expect(g.calls[2].body.requests[0].addSheet.properties).toMatchObject({ title: "hermosa_revenue_daily", gridProperties: { frozenRowCount: 1 } });
    expect(g.calls[3].body.values[1]).toEqual(["2024-12-01", "QC_MAIN", 2500, "", "", "", "historical", expect.stringMatching(/\+08:00$/)]);
  });

  it("later runs overwrite the same tab and clear leftover rows below; a small tab is grown first", async () => {
    const g = fakeGoogle([{ title: "hermosa_revenue_daily", rows: 2 }]);
    expect(await writeRevenue(rows, g.f, ENV)).toEqual({ ok: true, rows: 2 });
    expect(g.calls[2].body.requests[0].updateSheetProperties.properties).toEqual({ sheetId: 7, gridProperties: { rowCount: 53, columnCount: 26 } });
    const g2 = fakeGoogle([{ title: "hermosa_revenue_daily", rows: 3000 }]);
    await writeRevenue(rows, g2.f, ENV);
    expect(g2.calls.map((c) => c.method)).toEqual(["POST", "GET", "PUT", "POST"]);
    expect(decodeURIComponent(g2.calls[3].url)).toContain("'hermosa_revenue_daily'!A4:H3000:clear");
  });

  it("a Sheet that isn't shared with the service account says so", async () => {
    const g = fakeGoogle([], (u) => (u.includes("sheets.googleapis") ? 403 : null));
    const r = await writeRevenue(rows, g.f, ENV);
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain(`Share the Sheet with ${SA.client_email} as Editor`);
  });

  it("a custom tab name (REVENUE_SHEET_TAB) is used and quoted", async () => {
    const g = fakeGoogle([]);
    await replaceTab(SA, "S", "Hermosa's tab", [["a"]], g.f);
    expect(decodeURIComponent(g.calls[3].url)).toContain("'Hermosa''s tab'!A1:A1");
  });
});
