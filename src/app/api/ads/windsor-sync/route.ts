import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { syncRange } from "@/lib/windsor";

export const dynamic = "force-dynamic";

/**
 * update-0128 (v1.16.0): every 3 hours the database (pg_cron + pg_net) asks for a Windsor pull, signed with the shared
 * PUSH_SECRET. The app pulls those days from Windsor (key: Cloudflare secret WINDSOR_API_KEY), hands the rows back to the
 * database with the same secret, and reports how it went. The app holds no database key for this.
 */
export async function POST(req: Request) {
  const secret = process.env.PUSH_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: "NOT_CONFIGURED" }, { status: 503 });
  const given = req.headers.get("x-push-secret") ?? "";
  let diff = given.length ^ secret.length; // constant-time compare
  for (let i = 0; i < Math.max(given.length, secret.length); i++) diff |= (given.charCodeAt(i) || 0) ^ (secret.charCodeAt(i) || 0);
  if (diff !== 0) return NextResponse.json({ ok: false }, { status: 403 });
  let body: { run?: unknown; from?: unknown; to?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const run = typeof body.run === "string" && /^[0-9a-f-]{36}$/i.test(body.run) ? body.run : null;
  const from = day(body.from), to = day(body.to);
  if (!run || !from || !to || to < from) return NextResponse.json({ ok: false }, { status: 400 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const result = await syncRange({ rpc: (fn, args) => sb.rpc(fn, args), run, from, to, secret });
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
