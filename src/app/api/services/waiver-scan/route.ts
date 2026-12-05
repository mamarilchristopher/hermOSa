import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { Access } from "@/lib/access";
import { manilaToday } from "@/lib/dates";
import { WAIVER_BRANCHES, waiverFill, waiverSystem, waiverUser, type Choice, type RawWaiver } from "@/lib/waiverRead";

/**
 * Service log › Scan waiver (v1.4.0, CHRIS Dec 5): reads the 1–3 scanned pages (waiver pages 1 and 2, and the payment slip) of a client's signed waiver and returns what
 * can be filled into the Add a service form. Unclear fields come back blank, flagged for staff to confirm. Nothing is saved
 * here: staff check the form and save it as usual. Same reader and key as Expenses › Scan receipt (ANTHROPIC_API_KEY).
 * The lists (services, staff, add-ons) are the ones the person's form shows; they only steer the reader, the save checks
 * everything again.
 */
const MODEL = "claude-haiku-5-5"; // the small model, like the receipt scan (CHRIS Nov 28: keep scans cheap)
const json = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status });
const Choices = z.array(z.object({ id: z.string().min(1).max(64), name: z.string().min(1).max(160) })).max(500);

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json({ ok: false, error: "NOT_AUTHENTICATED" }, 401);
  const [{ data: acc }, { data: pin }] = await Promise.all([supabase.rpc("my_access"), supabase.rpc("my_pin_status")]);
  const access = acc as Access | null;
  if (!access || !access.grants?.length || (pin?.has_pin && !pin.verified) || (access.needs_mfa && !access.mfa)) return json({ ok: false, error: "FORBIDDEN" }, 403);
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return json({ ok: false, error: "NO_KEY" });

  const fd = await req.formData().catch(() => null);
  const pages = (fd?.getAll("page") ?? []).filter((f): f is File => f instanceof Blob && f.size > 100).slice(0, 3);
  if (!pages.length) return json({ ok: false, error: "NO_FILE" }, 400);
  if (pages.some((f) => !["image/jpeg", "image/png", "image/webp"].includes(f.type) || f.size > 5 * 1024 * 1024)) return json({ ok: false, error: "BAD_TYPE" });
  const parse = (k: string) => { try { return Choices.parse(JSON.parse(String(fd?.get(k) ?? "[]"))); } catch { return null; } };
  const services = parse("services"), staff = parse("staff"), addons = parse("addons");
  if (!services || !staff || !addons || !services.length) return json({ ok: false, error: "NO_LISTS" }, 400);

  const read = <T extends z.ZodType>(v: T) => z.object({ value: v.nullable(), clear: z.boolean() });
  const pick = (l: Choice[], extra: string[] = []) => {
    const all = [...l.map((x) => x.id), ...extra];
    return all.length ? z.enum(all as [string, ...string[]]) : z.string();
  };
  const Schema = z.object({
    is_waiver: z.boolean(),
    client_name: read(z.string()),
    fb_username: read(z.string()),
    date: read(z.string()),
    branch: read(z.enum(WAIVER_BRANCHES)),
    service_written: z.string().nullable(),
    service_id: read(pick(services)),
    amount: read(z.number()),
    grand_total: read(z.number()),
    lead_written: z.string().nullable(),
    lead_id: read(pick(staff)),
    assist_written: z.string().nullable(),
    assist_id: read(pick(staff, ["NONE"])),
    addons: z.array(z.object({ written: z.string(), addon_id: pick(addons).nullable(), amount: z.number().nullable(), clear: z.boolean() })),
    more_services: z.array(z.object({ written: z.string(), service_id: pick(services).nullable(), amount: z.number().nullable(), clear: z.boolean() })),
    session_no: read(z.number()),
    package_already_paid: z.boolean(),
    paid_today: read(z.number()),
    dp_before: z.number().nullable(),
    payments: z.array(z.object({ method: z.string(), amount: z.number().nullable() })),
    mismatches: z.array(z.string()),
    signed_page1: z.boolean(),
    signed_page2: z.boolean(),
    note: z.string(),
  });

  const today = manilaToday();
  const images: Anthropic.Beta.Messages.BetaContentBlockParam[] = [];
  for (const [i, f] of pages.entries()) {
    images.push({ type: "text", text: `Photo ${i + 1}:` });
    images.push({ type: "image", source: { type: "base64", media_type: f.type as "image/jpeg" | "image/png" | "image/webp", data: Buffer.from(await f.arrayBuffer()).toString("base64") } });
  }
  const client = new Anthropic({ apiKey: key, timeout: 90_000, maxRetries: 1 });
  let raw: RawWaiver | null = null;
  try {
    const res = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 8000,
      output_config: { effort: "medium", format: betaZodOutputFormat(Schema) },
      system: waiverSystem(services, staff, addons),
      messages: [{ role: "user", content: [...images, { type: "text", text: waiverUser(today, pages.length) }] }],
    });
    if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") return json({ ok: false, error: "NOT_READ" });
    raw = (res.parsed_output ?? null) as RawWaiver | null;
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return json({ ok: false, error: "BAD_KEY" });
    if (e instanceof Anthropic.RateLimitError) return json({ ok: false, error: "BUSY" });
    if (e instanceof Anthropic.BadRequestError) return json({ ok: false, error: "NOT_READ" });
    return json({ ok: false, error: "FAILED" });
  }
  if (!raw) return json({ ok: false, error: "NOT_READ" });
  return json({ ok: true, fill: waiverFill(raw, { services, staff, addons, today }) });
}
