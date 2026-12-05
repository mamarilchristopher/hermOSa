import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { adChatsFrom, validSignature } from "@/lib/metaWebhook";

/**
 * update-0118 (CHRIS Dec 4): Messenger webhook for ad tagging. Cloudflare secrets: META_WEBHOOK_VERIFY_TOKEN (the same
 * text typed in Meta's webhook setup), META_APP_SECRET (Meta app > Settings > Basic), META_SYSTEM_TOKEN (already set
 * for promo posting; reads the person's name) and PUSH_SECRET (already set; lets the database accept the chat).
 */
const GRAPH = "https://graph.facebook.com/v23.0";

/** Meta's one-time check when the webhook URL is saved. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const token = process.env.META_WEBHOOK_VERIFY_TOKEN;
  if (token && u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === token) {
    return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

const pageTokens = new Map<string, string>();
async function senderName(pageId: string, psid: string): Promise<string | null> {
  const sys = process.env.META_SYSTEM_TOKEN;
  if (!sys) return null;
  try {
    let pt = pageTokens.get(pageId);
    if (!pt) {
      const r = await fetch(`${GRAPH}/${pageId}?fields=access_token&access_token=${encodeURIComponent(sys)}`);
      pt = ((await r.json()) as { access_token?: string }).access_token;
      if (!pt) return null;
      pageTokens.set(pageId, pt);
    }
    const r = await fetch(`${GRAPH}/${psid}?fields=name&access_token=${encodeURIComponent(pt)}`);
    const j = (await r.json()) as { name?: string; error?: unknown };
    if (j.error) pageTokens.delete(pageId); // an old page token: fetch a fresh one next time
    return j.name?.trim() || null;
  } catch {
    return null;
  }
}

/** Each delivery: check Meta's signature, keep only chats that came from an ad, save them. Always answer 200 quickly. */
export async function POST(req: Request) {
  const appSecret = process.env.META_APP_SECRET, pushSecret = process.env.PUSH_SECRET;
  const raw = await req.text();
  if (!appSecret || !pushSecret) return NextResponse.json({ ok: false, error: "NOT_CONFIGURED" }, { status: 503 });
  if (!(await validSignature(raw, req.headers.get("x-hub-signature-256"), appSecret))) return NextResponse.json({ ok: false }, { status: 403 });
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  const chats = adChatsFrom(payload).slice(0, 50);
  if (!chats.length) return NextResponse.json({ ok: true, saved: 0 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  let saved = 0;
  for (const c of chats) {
    const name = await senderName(c.pageId, c.psid);
    const { data } = await sb.rpc("record_ad_chat", { p_secret: pushSecret, p_page: c.pageId, p_psid: c.psid, p_ad: c.adId,
      p_title: c.adTitle, p_name: name, p_at: c.at });
    if ((data as { ok?: boolean } | null)?.ok) saved++;
  }
  return NextResponse.json({ ok: true, saved });
}
