import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { writeRevenue } from "@/lib/revenueExport";

export const dynamic = "force-dynamic";

/**
 * update-0127 (v1.15.0): the database's nightly 2:00 AM run (pg_cron + pg_net) posts the day-by-branch sales rows here,
 * signed with the shared PUSH_SECRET. This writes them to the Eustaril Pulse Google Sheet and reports back how it went.
 * The app never reads the database for this, so it needs no database key.
 */
export async function POST(req: Request) {
  const secret = process.env.PUSH_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: "NOT_CONFIGURED" }, { status: 503 });
  const given = req.headers.get("x-push-secret") ?? "";
  let diff = given.length ^ secret.length; // constant-time compare
  for (let i = 0; i < Math.max(given.length, secret.length); i++) diff |= (given.charCodeAt(i) || 0) ^ (secret.charCodeAt(i) || 0);
  if (diff !== 0) return NextResponse.json({ ok: false }, { status: 403 });
  let body: { run?: string; rows?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  const run = typeof body.run === "string" && /^[0-9a-f-]{36}$/i.test(body.run) ? body.run : null;
  const result = await writeRevenue(body.rows);
  if (run) {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    await sb.rpc("revenue_export_report", {
      p_run: run, p_ok: result.ok, p_rows: result.ok ? result.rows : 0, p_note: result.ok ? null : result.error, p_secret: secret,
    });
  }
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
