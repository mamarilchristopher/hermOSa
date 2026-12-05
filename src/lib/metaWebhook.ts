/**
 * update-0118 (CHRIS Dec 4): the Messenger webhook. Meta calls hermosaos.com/api/meta/webhook when someone messages a
 * branch page. Only chats that started from an ad are kept (page, the person's page-scoped id, the ad); no message text.
 */

export type AdChat = { pageId: string; psid: string; adId: string; adTitle: string | null; at: string };

/** The 4 Hermosa pages (the same list the promo posting uses). Anything else is ignored. */
export const HERMOSA_PAGE_IDS = ["103117851723422", "101404945363588", "112393681804031", "257589974108824"];

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, raw body). Constant-time compare. */
export async function validSignature(rawBody: string, header: string | null, appSecret: string): Promise<boolean> {
  if (!header || !appSecret || !header.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const want = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const got = header.slice(7).toLowerCase();
  let diff = want.length ^ got.length;
  for (let i = 0; i < Math.max(want.length, got.length); i++) diff |= (want.charCodeAt(i) || 0) ^ (got.charCodeAt(i) || 0);
  return diff === 0;
}

type Referral = { source?: string; ad_id?: string | number; ads_context_data?: { ad_title?: string } };
type Messaging = {
  sender?: { id?: string }; recipient?: { id?: string }; timestamp?: number;
  referral?: Referral; message?: { is_echo?: boolean; referral?: Referral }; postback?: { referral?: Referral };
};
type Payload = { object?: string; entry?: { id?: string; time?: number; messaging?: Messaging[] }[] };

/**
 * Ad chats in one webhook delivery. A chat counts when its referral says source ADS, wherever Meta puts it: on the event
 * (messaging_referrals), on the first message (messages) or on Get Started (postbacks). Echoes of the page's own replies
 * and other pages are skipped.
 */
export function adChatsFrom(payload: unknown): AdChat[] {
  const p = (payload ?? {}) as Payload;
  if (p.object !== "page" || !Array.isArray(p.entry)) return [];
  const out: AdChat[] = [];
  for (const e of p.entry) {
    for (const m of Array.isArray(e?.messaging) ? e.messaging : []) {
      if (m?.message?.is_echo) continue;
      const ref = m?.referral ?? m?.message?.referral ?? m?.postback?.referral;
      if (!ref || String(ref.source ?? "").toUpperCase() !== "ADS" || ref.ad_id == null) continue;
      const pageId = String(m.recipient?.id ?? e.id ?? "");
      const psid = String(m.sender?.id ?? "");
      if (!HERMOSA_PAGE_IDS.includes(pageId) || !psid || psid === pageId) continue;
      const ms = Number(m.timestamp ?? e.time ?? Date.now());
      out.push({ pageId, psid, adId: String(ref.ad_id), adTitle: ref.ads_context_data?.ad_title?.trim() || null, at: new Date(ms).toISOString() });
    }
  }
  return out;
}
