// v1.15.0 (update-0127): write a whole tab of a Google Sheet with a Google service account, from a Cloudflare Worker.
// Uses only fetch and WebCrypto (no Google SDK). The service account's JSON key is the Cloudflare secret GOOGLE_SA_JSON.

export type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };
export type Cell = string | number | null;

const SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";

/** Reads the pasted JSON key; null when it is missing or not a service account key. */
export function parseServiceAccount(json: string | undefined): ServiceAccount | null {
  if (!json) return null;
  try {
    const sa = JSON.parse(json) as Partial<ServiceAccount>;
    if (typeof sa.client_email !== "string" || typeof sa.private_key !== "string" || !sa.private_key.includes("PRIVATE KEY")) return null;
    return { client_email: sa.client_email, private_key: sa.private_key, token_uri: sa.token_uri };
  } catch {
    return null;
  }
}

const b64url = (input: Uint8Array | string) => {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

function pemToDer(pem: string): ArrayBuffer {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\\n/g, "").replace(/\s+/g, "");
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** The signed JWT Google trades for an access token (RS256). */
export async function signedAssertion(sa: ServiceAccount, nowSec = Math.floor(Date.now() / 1000)): Promise<string> {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({
    iss: sa.client_email, scope: SCOPE, aud: sa.token_uri ?? "https://oauth2.googleapis.com/token", iat: nowSec, exp: nowSec + 3600,
  }));
  const key = await crypto.subtle.importKey("pkcs8", pemToDer(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${claims}`)));
  return `${header}.${claims}.${b64url(sig)}`;
}

async function accessToken(sa: ServiceAccount, f: typeof fetch): Promise<string> {
  const res = await f(sa.token_uri ?? "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: await signedAssertion(sa) }).toString(),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; error_description?: string; error?: string };
  if (!res.ok || !data.access_token) throw new Error(`Google sign-in failed: ${data.error_description ?? data.error ?? res.status}`);
  return data.access_token;
}

async function call(f: typeof fetch, token: string, who: string, url: string, init: RequestInit = {}) {
  const res = await f(url, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string; status?: string } } & Record<string, unknown>;
  if (!res.ok) {
    const why = data.error?.message ?? String(res.status);
    throw new Error(res.status === 403 || res.status === 404
      ? `The Sheet can't be opened by the service account (${why}). Share the Sheet with ${who} as Editor.`
      : `Google Sheets error: ${why}`);
  }
  return data;
}

const colLetter = (n: number) => { let s = ""; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const a1 = (tab: string, range: string) => encodeURIComponent(`'${tab.replace(/'/g, "''")}'!${range}`);

/**
 * Replaces the whole tab with `values` (header row first). Makes the tab if it isn't there and grows it if needed.
 * Writes first, then clears what is left below, so the tab is never empty mid-run. Running it again gives the same tab.
 */
export async function replaceTab(sa: ServiceAccount, sheetId: string, tab: string, values: Cell[][], f: typeof fetch = fetch): Promise<{ rows: number }> {
  const token = await accessToken(sa, f);
  const base = `${SHEETS}/${encodeURIComponent(sheetId)}`;
  const meta = (await call(f, token, sa.client_email, `${base}?fields=sheets.properties(sheetId,title,gridProperties)`)) as {
    sheets?: { properties: { sheetId: number; title: string; gridProperties?: { rowCount?: number; columnCount?: number } } }[];
  };
  const width = Math.max(...values.map((r) => r.length));
  const need = values.length;
  const found = meta.sheets?.find((s) => s.properties.title === tab)?.properties;
  let rowCount = found?.gridProperties?.rowCount ?? 0;
  const requests: unknown[] = [];
  if (!found) {
    rowCount = need + 50;
    requests.push({ addSheet: { properties: { title: tab, gridProperties: { rowCount, columnCount: Math.max(width, 8), frozenRowCount: 1 } } } });
  } else if (rowCount < need || (found.gridProperties?.columnCount ?? 0) < width) {
    rowCount = Math.max(rowCount, need + 50);
    requests.push({ updateSheetProperties: {
      properties: { sheetId: found.sheetId, gridProperties: { rowCount, columnCount: Math.max(found.gridProperties?.columnCount ?? 0, width) } },
      fields: "gridProperties.rowCount,gridProperties.columnCount",
    } });
  }
  if (requests.length) await call(f, token, sa.client_email, `${base}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests }) });
  const last = colLetter(width);
  const body = values.map((r) => r.map((c) => (c === null ? "" : c)));
  await call(f, token, sa.client_email, `${base}/values/${a1(tab, `A1:${last}${need}`)}?valueInputOption=RAW`, {
    method: "PUT", body: JSON.stringify({ majorDimension: "ROWS", values: body }),
  });
  if (rowCount > need) await call(f, token, sa.client_email, `${base}/values/${a1(tab, `A${need + 1}:${last}${rowCount}`)}:clear`, { method: "POST", body: "{}" });
  return { rows: need - 1 };
}
