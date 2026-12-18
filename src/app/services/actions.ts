"use server";
import { revalidatePath } from "next/cache";
import { manilaToday } from "@/lib/dates";
import { z } from "zod";
import { nameScore } from "@/lib/arrivals";
import { createClient } from "@/lib/supabase/server";
import { centsToPhp, phpToCents } from "@/lib/csv";
import { errorText } from "@/lib/access";
import { isTestService } from "@/lib/serviceOrder";
import { isDpService } from "@/lib/commission";
import { testResult } from "@/lib/serviceTest";
import { firstPlan, promoOf, type PromoOptions } from "@/lib/promoTrack";
import { glowKeyOf } from "@/lib/glowUp";
import { PAID_TO_VALUES, paidToLabel } from "@/lib/paidTo";
import { dpFor, dpNote, type OpenDp } from "@/lib/downPayments";
import { barbieDoseFor, isBarbieTrio } from "@/lib/barbieDoses";

export type ActionState = { error?: string; ok?: string; at?: number; duplicate?: string; link?: string } | undefined;

const Log = z.object({
  branch: z.uuid(),
  date: z.iso.date(),
  service: z.uuid(),
  amount: z.string().trim().max(20).optional(),
  kind: z.enum(["PAID", "BACKJOB", "CHECKUP", "NO_CHARGE"]),
  type: z.enum(["LEAD", "ASSIST", "SOLO", "NONCOMMI"]),
  employee: z.uuid(),
  partner: z.union([z.uuid(), z.literal("")]).optional(),
  note: z.string().trim().max(300).optional(),
  client: z.string().trim().min(2).max(120),
  price_note: z.string().trim().max(300).optional(),
  folder: z.uuid(),
  photos: z.string().max(20000),
  proofs: z.string().max(5000).optional(),
  share: z.literal("1").optional(),
  session: z.coerce.number().int().min(1).max(15).default(1),
  meds: z.union([z.uuid(), z.string().regex(/^free:[0-9a-f-]{36}$/), z.literal("")]).optional(),
  addons: z.string().max(2000).optional(),
  more: z.string().max(4000).optional(),
  double: z.literal("1").optional(),
  promo_client: z.union([z.uuid(), z.literal("new"), z.literal("")]).optional(),
  promo_contact: z.string().trim().max(40).optional(),
  promo_payments: z.coerce.number().int().min(1).max(6).optional(),
  no_ba: z.literal("1").optional(),
  booking: z.uuid().optional(),
  paid_to: z.enum(PAID_TO_VALUES).optional(),
  dp_for: z.union([z.uuid(), z.literal("")]).optional(),
  dp_ids: z.string().max(400).optional(),
  bill: z.string().trim().max(20).optional(),
});
const Photos = z.array(z.object({ kind: z.enum(["WAIVER", "BEFORE", "AFTER"]), path: z.string().max(300), thumb: z.string().max(300).nullable() })).max(20);

export async function logService(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const p = Log.safeParse(Object.fromEntries(["branch", "date", "service", "amount", "kind", "type", "employee", "partner", "note", "client", "price_note", "folder", "photos", "share", "session", "meds", "proofs", "addons", "more", "promo_client", "promo_contact", "promo_payments", "no_ba", "booking", "double", "paid_to", "dp_for", "dp_ids", "bill"].map((k) => [k, fd.get(k) ?? undefined])));
  if (!p.success) return { error: "Fill in the client's name, the service, the amount paid and who did it." };
  let photos;
  try { photos = Photos.parse(JSON.parse(p.data.photos || "[]")); } catch { return { error: "The photos didn't attach. Remove them and add them again." }; }
  if (p.data.partner && p.data.partner === p.data.employee) return { error: "The lead and the assistant must be different people." };
  const paid = p.data.kind === "PAID";
  const supabase = await createClient();
  // v1.20.1 (CHRIS Dec 13): Barbie Arms Trio session 2 / 3 goes in as the 2nd / 3rd dose item (₱50, update-0129).
  if (p.data.session === 2 || p.data.session === 3) {
    const { data: picked } = await supabase.from("services").select("name").eq("id", p.data.service).maybeSingle();
    if (picked && isBarbieTrio(picked.name as string)) {
      const { data: doses } = await supabase.from("services").select("id, name, active").ilike("name", "%barbie%");
      const dose = barbieDoseFor(picked.name as string, p.data.session, (doses ?? []) as { id: string; name: string; active: boolean }[]);
      if (dose) p.data.service = dose;
    }
  }
  // "*": session_prices only exists after update-0068.
  const { data: svcRow } = await supabase.from("services").select("*").eq("id", p.data.service).maybeSingle();
  const sessions = Array.isArray(svcRow?.session_prices) ? (svcRow.session_prices as (number | string)[]).map(Number) : null;
  const zeroOk = !!svcRow && !Number(svcRow.price_cents ?? 0) && svcRow.commission_cents != null; // bundle sessions, later doses
  // Geraldine's list (Nov 27): package sessions already paid for were saved as "No charge", so no session commission.
  if (sessions && p.data.kind === "NO_CHARGE") return { error: "A package session already paid for (or a free one) is logged as Paid with ₱0, so the session commission is paid. Choose Paid and type 0." };
  let cents = 0;
  if (paid) {
    try {
      cents = phpToCents((p.data.amount ?? "").replace(/[,₱\s]/g, ""));
    } catch {
      return { error: "Enter the amount paid, e.g. 2500 or 2500.50" };
    }
    if (cents < 0 || (cents === 0 && !zeroOk)) return { error: "Enter the amount paid. If the client didn't pay, choose Backjob, Check-up or No charge." };
    // CHRIS Nov 27: bundle sessions have no preset amount (clients pay differently per promo); staff type what was paid
    // and management approves it with the entry, as always. Only the session number is checked.
    if (sessions && p.data.session > sessions.length) return { error: `This bundle has ${sessions.length} sessions. Pick a session from 1 to ${sessions.length}.` };
    if (sessions && (p.data.amount ?? "").trim() === "") return { error: "Type what the client paid for this session (0 if nothing)." };
  }
  // update-0106 (CHRIS Nov 28): a backjob may be paid (any amount) or free (₱0, shown as "Service (retouch/backjob)"). No commission.
  if (p.data.kind === "BACKJOB") {
    if ((p.data.amount ?? "").trim() === "") return { error: "Type what the client paid for the backjob, or 0 if it's free." };
    try {
      cents = phpToCents((p.data.amount ?? "").replace(/[,₱\s]/g, ""));
    } catch {
      return { error: "Enter the amount paid, e.g. 2500, or 0 if the backjob is free." };
    }
    if (cents < 0) return { error: "Enter the amount paid, or 0 if the backjob is free." };
  }
  // CHRIS Nov 26 (update-0080): add-ons, each its own line of this visit at 5% commission. Checked before anything is saved.
  let addons: { service: string; cents: number }[] = [];
  if (paid && p.data.addons) {
    try {
      addons = z.array(z.object({ service: z.uuid(), amount: z.string().max(20) })).max(5).parse(JSON.parse(p.data.addons))
        .map((a) => ({ service: a.service, cents: phpToCents(a.amount.replace(/[,₱\s]/g, "")) }));
    } catch { return { error: "Enter what the client paid for each add-on, e.g. 500." }; }
    if (addons.some((a) => !(a.cents > 0))) return { error: "Enter what the client paid for each add-on, e.g. 500." };
  }
  // update-0093 (CHRIS Nov 27): more services of the same visit, each its own line with the usual commission rules.
  let more: { service: string; cents: number; note: string }[] = [];
  if (paid && p.data.more) {
    try {
      more = z.array(z.object({ service: z.uuid(), amount: z.string().max(20), note: z.string().max(300) })).max(8).parse(JSON.parse(p.data.more))
        .map((a) => ({ service: a.service, cents: phpToCents(a.amount.replace(/[,₱\s]/g, "")), note: a.note.trim() }));
    } catch { return { error: "Enter what the client paid for each extra service, e.g. 1500." }; }
    if (more.some((a) => !(a.cents > 0))) return { error: "Enter what the client paid for each extra service, e.g. 1500." };
  }
  // update-0123 (CHRIS Dec 7): a down payment says which service it is for. A sale may use the client's unused down
  // payment(s): the form sends the full bill; the amount saved is the bill minus the DP (declared that day), the commission
  // goes on the full bill (apply_down_payments, after saving).
  const svcIsDp = !!svcRow && isDpService(svcRow.name as string);
  if (svcIsDp && paid && !p.data.dp_for) return { error: "Pick which service the down payment is for." };
  let dps: OpenDp[] = [];
  let priceNote = p.data.price_note || null;
  if (paid && !svcIsDp && p.data.dp_ids) {
    let ids: string[] = [];
    try { ids = z.array(z.uuid()).min(1).max(5).parse(JSON.parse(p.data.dp_ids)); } catch { ids = []; }
    if (ids.length) {
      const { data: openRaw, error: openErr } = await supabase.rpc("open_down_payments");
      if (openErr) return { error: openErr.code === "PGRST202" ? "Down payments need database update-0123. Ask the owner to run it, or untick the down payment for now." : "Could not check the down payment. Try again." };
      dps = dpFor((openRaw ?? []) as OpenDp[], p.data.client, p.data.date).filter((d) => ids.includes(d.id));
      if (dps.length !== ids.length) return { error: "That down payment was already used or isn't this client's. Refresh the page and try again." };
      let bill = 0;
      try { bill = phpToCents((p.data.bill ?? "").replace(/[,₱\s]/g, "")); } catch { return { error: "Enter the client's total bill, e.g. 8999" }; }
      const dpSum = dps.reduce((s, d) => s + Number(d.cents), 0);
      if (bill - dpSum <= 0) return { error: `The down payment (${centsToPhp(dpSum)}) covers the whole bill. Untick the down payment and ask the owner or GM how to log it.` };
      cents = bill - dpSum;
      priceNote = dpNote(dps, priceNote, centsToPhp);
    }
  }
  // update-0087: a promo item needs the client's promo (or "new" to start it); price 0 / no price = bundles, promo items.
  const mayBePromo = !!svcRow && !Number(svcRow.price_cents ?? 0);
  const { data: promoData } = mayBePromo ? await supabase.rpc("promo_log_options") : { data: null };
  const pm = promoData?.ok ? promoOf(p.data.service, promoData as PromoOptions) : null;
  if (pm && !p.data.promo_client) return { error: `Pick the client's promo for ${pm.promo.title}, or "New client" if they're buying it today.` };
  if (pm && dps.length) return { error: "A down payment can't come off a promo session. Untick the down payment." };
  if (pm && !paid) return { error: "Promo sessions are logged as Paid (₱0 when the client already paid). For a backjob or check-up, pick the usual service." };
  // v1.18.0 (CHRIS): Glow Up Year plans are paid in full, once, before the first session.
  if (pm?.pay && glowKeyOf(pm.promo.parts)) {
    const pcRow = p.data.promo_client && p.data.promo_client !== "new" ? (promoData as PromoOptions).clients.find((c) => c.id === p.data.promo_client) : null;
    const due = pcRow ? Math.max(0, pcRow.price_cents - pcRow.paid_cents) : pm.promo.price_cents;
    if (cents !== due) return { error: `${pm.promo.title} is paid in full only: ${centsToPhp(due)}.` };
  }
  // CHRIS Nov 26: "already logged?" checks the same client and service today (not staff and amount).
  if (fd.get("confirm") !== "1") {
    const like = p.data.client.trim().replace(/[\\%_]/g, (c) => "\\" + c);
    const { data: same } = await supabase.from("service_logs").select("created_at").eq("branch_id", p.data.branch).eq("service_date", p.data.date)
      .eq("service_id", p.data.service).neq("state", "REJECTED").ilike("client_name", like).order("created_at", { ascending: false }).limit(1);
    if (same?.length) {
      const at = new Date(same[0].created_at).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" });
      return { duplicate: `${p.data.client.trim()} already has this service logged today (at ${at}). Is this a separate visit?`, at: Date.now() };
    }
  }
  const noBa = p.data.no_ba === "1";
  const promoArgs = pm ? {
    p_promo_client: p.data.promo_client === "new" ? null : p.data.promo_client,
    p_new: p.data.promo_client === "new" ? { promo_id: pm.promo.id, contact: p.data.promo_contact || null, schedule: firstPlan(pm.promo, p.data.date), payments: p.data.promo_payments ?? 1 } : null,
    p_session: pm.part && !pm.promo.pay_service_id ? p.data.session : null,
  } : null;
  const { data, error } = pm ? await supabase.rpc("log_promo_visit", {
    ...promoArgs,
    p_branch: p.data.branch, p_date: p.data.date, p_service: p.data.service, p_amount_cents: cents, p_type: p.data.type === "LEAD" && !p.data.partner ? "SOLO" : p.data.type,
    p_employee: p.data.employee, p_partner: p.data.partner || null, p_note: p.data.note || null,
    p_client: p.data.client, p_price_note: p.data.price_note || null, p_folder: p.data.folder, p_photos: photos, p_share: p.data.share === "1",
    ...(noBa ? { p_before_after: false } : {}),
  }) : await supabase.rpc("log_client_visit", {
    p_branch: p.data.branch, p_date: p.data.date, p_service: p.data.service, p_amount_cents: cents, p_type: !paid ? "NONCOMMI" : p.data.type === "LEAD" && !p.data.partner ? "SOLO" : p.data.type,
    p_employee: p.data.employee, p_partner: paid ? p.data.partner || null : null, p_note: p.data.note || null,
    p_kind: p.data.kind, p_confirm: true, // the client + service check above replaces the old staff + amount check
    p_client: p.data.client, p_price_note: priceNote, p_folder: p.data.folder, p_photos: photos, p_share: p.data.share === "1",
    // CHRIS Nov 26: session number (update-0064). Session 1 is the default, so it is sent only when it's 2 to 15.
    // update-0091: "Service has before and after photo?" unticked. Sent with the session number (both go to the same call).
    ...(p.data.session > 1 || noBa ? { p_session: p.data.session } : {}),
    ...(noBa ? { p_before_after: false } : {}),
  });
  if (error?.message?.includes("WRONG_BRANCH_TODAY")) return { error: errorText("WRONG_BRANCH_TODAY") };
  if (error) return { error: error.code === "PGRST202" ? noBa ? "No before and after photo needs database update-0091. Ask the owner to run it, or add the photos for now." : (p.data.session > 1 ? "Session numbers need database update-0064. Ask the owner to run it, or save it as Session 1 for now." : "The owner needs to run update-0053 in Supabase first.") : "Could not save. Try again." };
  if (!data.ok && data.error === "POSSIBLE_DUPLICATE") {
    const at = new Date(data.existing.at).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" });
    return { duplicate: `${data.existing.by} already logged this service for the same staff and amount today at ${at}. Is this a different client?`, at: Date.now() };
  }
  if (!data.ok && pm) return { error: promoError(data) };
  if (!data.ok) return { error: errorText(data.error) };
  // CHRIS Nov 26 (update-0069): meds go in as their own line of this visit, no commission.
  let medsNote = "";
  if (p.data.meds) {
    const free = p.data.meds.startsWith("free:");
    const { data: m, error: mErr } = await supabase.rpc("log_meds", { p_log: data.id, p_service: free ? p.data.meds.slice(5) : p.data.meds, p_free: free });
    medsNote = mErr || !m?.ok ? " The meds didn't save: add them again as their own entry." : free ? " Free meds package added." : " Meds added.";
  }
  let addonsOk = 0;
  for (const a of addons) {
    const { data: ad, error: adErr } = await supabase.rpc("log_addon", { p_log: data.id, p_service: a.service, p_amount_cents: a.cents });
    if (!adErr && ad?.ok) { addonsOk++; continue; }
    medsNote += adErr?.code === "PGRST202" ? " Add-ons need database update-0080: ask the owner to run it, then log the add-on as its own entry."
      : ` An add-on didn't save${ad?.error ? ` (${errorText(ad.error)})` : ""}: log it again as its own entry.`;
  }
  if (addonsOk) medsNote += addonsOk === 1 ? " Add-on added." : ` ${addonsOk} add-ons added.`;
  let moreOk = 0;
  for (const a of more) {
    const { data: ex, error: exErr } = await supabase.rpc("log_extra_service", { p_log: data.id, p_service: a.service, p_amount_cents: a.cents, p_price_note: a.note || null });
    if (!exErr && ex?.ok) { moreOk++; continue; }
    medsNote += exErr?.code === "PGRST202" ? " More services need database update-0093: ask the owner to run it, then log the other service as its own entry."
      : ex?.error === "PRICE_NOTE_REQUIRED" ? " A service with a different price didn't save: log it again with the reason."
      : ` A service didn't save${ex?.error ? ` (${errorText(ex.error)})` : ""}: log it again as its own entry.`;
  }
  if (moreOk) medsNote += moreOk === 1 ? " 1 more service added." : ` ${moreOk} more services added.`;
  // update-0095 (CHRIS Nov 27): a double dose uses 2 sessions of the package: the next session is added to this visit.
  if (paid && p.data.double && sessions) {
    const { data: dd, error: ddErr } = await supabase.rpc("log_double_dose", { p_log: data.id });
    medsNote += !ddErr && dd?.ok ? ` Double dose: session ${dd.session} added too.`
      : ddErr?.code === "PGRST202" ? " Double dose needs database update-0095: ask the owner to run it, then log the next session as its own entry (₱0)."
      : dd?.error === "SESSION_LIMIT" ? ` Double dose: this package has only ${dd.of} sessions, so no extra session was added.`
      : ` The double dose's second session didn't save${dd?.error ? ` (${errorText(dd.error)})` : ""}: log it as its own entry (₱0).`;
  }
  // update-0088 (CHRIS Nov 27): tag the backjob (what needed fixing, first treatment and who did it) for tracking.
  if (p.data.kind === "BACKJOB") {
    const staff = String(fd.get("bj_staff") ?? "");
    const reason = String(fd.get("bj_reason") ?? "");
    const { data: bj, error: bjErr } = await supabase.rpc("tag_backjob", {
      p_log: data.id, p_staff: /^[0-9a-f-]{36}$/.test(staff) ? staff : null, p_reason: /^[A-Z_]{2,20}$/.test(reason) ? reason : null, p_note: null, p_original: null,
    });
    if (bjErr?.code !== "PGRST202" && (bjErr || !bj?.ok)) medsNote += " The backjob details didn't save: the owner or GM can add them on Clinic › Backjobs.";
  }
  // update-0123: which service the down payment is for; or the client's down payment(s) taken off this sale.
  if (svcIsDp && paid && p.data.dp_for) {
    const { data: rd, error: rdErr } = await supabase.rpc("record_down_payment", { p_log: data.id, p_for_service: p.data.dp_for });
    if (rdErr || !rd?.ok) medsNote += " Which service the down payment is for didn't save: tell the owner or GM.";
    else medsNote += ` Down payment for ${rd.for}: it comes off the client's bill when they come back.`;
  }
  if (dps.length) {
    const { data: ad, error: adErr } = await supabase.rpc("apply_down_payments", { p_log: data.id, p_dps: dps.map((d) => d.id) });
    medsNote += adErr || !ad?.ok ? " The down payment didn't link to this sale: tell the owner or GM (the commission is on the amount paid today until it's fixed)."
      : ` Down payment ${centsToPhp(Number(ad.dp_cents))} taken off the ${centsToPhp(Number(ad.bill_cents))} bill; the commission is on the full bill.`;
  }
  // CHRIS Nov 27 (update-0085): a balance after a DP earns 5% of the whole package price.
  if (paid && !dps.length && fd.get("after_dp") === "1") {
    const { data: dp, error: dpErr } = await supabase.rpc("set_after_dp", { p_log: data.id, p_on: true });
    medsNote += dpErr || !dp?.ok ? " The DP balance mark didn't save: ask the owner or GM to tap \"Balance after DP\" on the entry." : " Marked as the balance after a DP (commission on the full price).";
  }
  // update-0103 (CHRIS Nov 28): the account the payment went to, for the whole visit (after its meds/add-ons/extra lines exist).
  if ((paid || (p.data.kind === "BACKJOB" && cents > 0)) && p.data.paid_to) {
    const { data: pt, error: ptErr } = await supabase.rpc("set_service_paid_to", { p_log: data.id, p_paid_to: p.data.paid_to });
    if (ptErr?.code !== "PGRST202" && (ptErr || !pt?.ok)) medsNote += " The payment account didn't save: the owner or GM can set it with Fix entry.";
  }
  // CHRIS Nov 26 (update-0075): optional proof of payment, kept in its own folder.
  let proofs: { path: string; thumb: string | null }[] = [];
  try { proofs = z.array(z.object({ path: z.string().max(300), thumb: z.string().max(300).nullable() })).max(5).parse(JSON.parse(p.data.proofs || "[]")); } catch { proofs = []; }
  if (proofs.length) {
    const { data: pr, error: prErr } = await supabase.rpc("add_payment_proof", { p_log: data.id, p_photos: proofs });
    medsNote += prErr || !pr?.ok ? " The proof of payment didn't save: attach it again on the entry." : " Proof of payment attached.";
  }
  // update-0091 (CHRIS Nov 27): logged from a booking. The waiver name (when it differs from the Facebook name) is saved on the
  // booking and takes priority in all records; the entry is linked to the booking, which becomes Done.
  if (p.data.booking) {
    const { data: wv } = await supabase.rpc("set_booking_waiver", { p_id: p.data.booking, p_name: p.data.client });
    const { data: ln, error: lnErr } = await supabase.rpc("link_booking_log", { p_booking: p.data.booking, p_log: data.id });
    medsNote += lnErr || !ln?.ok || !wv?.ok ? " It didn't link to the booking: use Already logged? Link it on Bookings." : " Linked to the booking (marked Done).";
    revalidatePath("/bookings");
  } else if (p.data.client) {
    // v0.106.6 (CHRIS Nov 28): logged without opening the booking, but the client has an arrived booking that day at this
    // branch with the same name (Facebook or waiver name): tie them so the booking isn't left without its sale.
    const { data: me } = await supabase.from("service_logs").select("merged_into").eq("id", data.id).maybeSingle();
    if (!me?.merged_into) {
      const { data: bks } = await supabase.from("bookings").select("id, client_name, waiver_name").eq("branch_id", p.data.branch)
        .eq("appointment_date", p.data.date).in("status", ["ARRIVING", "ARRIVED", "DONE"]).limit(100);
      const same = ((bks ?? []) as { id: string; client_name: string | null; waiver_name: string | null }[])
        .filter((b) => nameScore(b.client_name, p.data.client) === 3 || nameScore(b.waiver_name, p.data.client) === 3);
      if (same.length) {
        const { data: taken } = await supabase.from("service_logs").select("booking_id").in("booking_id", same.map((b) => b.id)).neq("state", "REJECTED");
        const free = same.filter((b) => !((taken ?? []) as { booking_id: string }[]).some((t) => t.booking_id === b.id));
        if (free.length === 1) {
          const { data: ln } = await supabase.rpc("link_booking_log", { p_booking: free[0].id, p_log: data.id });
          if (ln?.ok) { medsNote += " Matched to this client's booking (marked Done)."; revalidatePath("/bookings"); }
        }
      }
    }
  }
  revalidatePath("/services");
  revalidatePath("/me");
  const [{ data: svc }, { data: emp }] = await Promise.all([
    supabase.from("services").select("name").eq("id", p.data.service).maybeSingle(),
    supabase.from("employees").select("commission_eligible").eq("id", p.data.employee).maybeSingle(),
  ]);
  if (isTestService(svc?.name)) {
    return { ok: testResult({ kind: p.data.kind, cents, type: !paid ? "NONCOMMI" : p.data.type === "LEAD" && !p.data.partner ? "SOLO" : p.data.type, eligible: emp?.commission_eligible ?? null, photos, photosDue: !!data.photos_due }), at: Date.now() };
  }
  if (pm) {
    medsNote = (data.payment ? ` Payment for ${pm.promo.title}.` : ` ${pm.promo.title}: session ${data.session} of ${data.of}.`) + (data.new ? (glowKeyOf(pm.promo.parts) ? " Their Glow Up Year has started: open it below to print their schedule, clinic copy, session card and safety checklist, or copy the plan for their chat." : " Their promo has started: send them the schedule below.") : "") + medsNote;
    revalidatePath("/promos");
  }
  const link = pm && data.promo_client ? `/promos/client/${data.promo_client}` : undefined;
  if (data.photos_due) return { link, ok: ("Saved. The lead and assist were asked to add the client photos and waiver; their commission is held until they do.") + medsNote, at: Date.now() };
  const on = p.data.date === manilaToday() ? "" : ` for ${new Date(`${p.data.date}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}`;
  if (data.state === "APPROVED") return { link, ok: (paid ? `Saved and approved${on}.` : `Saved${on}. Unpaid visit logged (no commission).`) + medsNote, at: Date.now() };
  return { link, ok: (paid ? "Saved. Waiting for manager sign-off." : "Saved. Unpaid visit logged (no commission).") + medsNote, at: Date.now() };
}

/** update-0087: what went wrong with a promo session, in plain words. */
function promoError(d: { error: string; of?: number; session?: number; balance?: number; ends_on?: string; due?: number; used?: number }): string {
  switch (d.error) {
    case "PROMO_PAY_FIRST": return d.used ? `Sessions follow payments: this client has used the ${d.used} session${d.used === 1 ? "" : "s"} paid so far. Log at least ${centsToPhp(d.due ?? 0)} on the promo's payment line first.` : `Log the client's payment first (at least ${centsToPhp(d.due ?? 0)}) on the promo's payment line, choosing New client there. Then log the session.`;
    case "PROMO_USED_UP": return `This client has used all ${d.of} sessions of this item.`;
    case "PROMO_SESSION": return `This client is on session ${d.session} of ${d.of}. Pick that session.`;
    case "PROMO_PAY_LINE": return "Program sessions are already paid for, so they're ₱0. Log any payment on the promo's payment line.";
    case "PROMO_OVERPAID": return `That's more than the client owes. Balance: ${centsToPhp(d.balance ?? 0)}.`;
    case "PROMO_EXPIRED": return `This client's promo ended on ${d.ends_on}. Ask an owner or the GM to extend it on the client's schedule page.`;
    case "PROMO_CLIENT_CLOSED": return "This client's promo is finished or cancelled.";
    case "PROMO_CLIENT_EXISTS": return "This client already has this promo. Pick their name in the list instead of New client.";
    case "PROMO_NOT_RUNNING": return "This promo has ended, so no new clients can start it.";
    case "NOT_PROMO_SERVICE": return "That item isn't part of this client's promo.";
    default: return errorText(d.error);
  }
}

export async function decideLog(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const id = z.uuid().safeParse(fd.get("log"));
  const approve = fd.get("decision") === "approve";
  if (!id.success) return { error: "Try again." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("decide_service_log", { p_log: id.data, p_approve: approve, p_note: String(fd.get("note") ?? "") || null });
  if (error) return { error: "Could not save. Try again." };
  if (!data.ok) return { error: errorText(data.error) };
  // update-0101: meds / add-ons merged into this sale follow its decision.
  for (const c of await mergedLines(supabase, [id.data], "PENDING"))
    await supabase.rpc("decide_service_log", { p_log: c, p_approve: approve, p_note: approve ? null : `With the main sale: ${String(fd.get("note") ?? "").trim()}`.slice(0, 300) });
  revalidatePath("/services");
  revalidatePath("/services/overdue");
  revalidatePath("/people");
  return { ok: approve ? "Approved" : "Rejected" };
}

/** Approve several entries at once (update-0060): the ticked ones, or all waiting ones of the day. */
export async function approveMany(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const raw = fd.get("decision") === "all" ? fd.getAll("all") : fd.getAll("pick");
  const ids = z.array(z.uuid()).max(300).safeParse(raw.map(String));
  if (!ids.success) return { error: "Try again." };
  if (!ids.data.length) return { error: "Tick at least one entry first." };
  const supabase = await createClient();
  // update-0101: meds / add-ons merged into a ticked sale are approved with it.
  const withLines = [...new Set([...ids.data, ...(await mergedLines(supabase, ids.data, "PENDING"))])].slice(0, 300);
  const { data, error } = await supabase.rpc("approve_service_logs", { p_logs: withLines });
  if (error) return { error: error.code === "PGRST202" ? "The owner needs to run update-0060 in Supabase first." : "Could not save. Try again." };
  if (!data.ok) return { error: errorText(data.error) };
  revalidatePath("/services");
  revalidatePath("/people");
  return { ok: `Approved ${data.approved}.${data.skipped ? ` ${data.skipped} couldn't be (already decided or not yours to approve).` : ""}` };
}

export async function addService(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const name = z.string().trim().min(2).max(120).safeParse(fd.get("name"));
  if (!name.success) return { error: "Type the service name." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_service", { p_name: name.data });
  if (error) return { error: "Could not save. Try again." };
  if (!data.ok) return { error: errorText(data.error) };
  revalidatePath("/services");
  return { ok: data.duplicate ? "That service is already in the list." : `Added "${name.data}".` };
}

/** CHRIS Nov 26 (update-0073): management moves an entry to the right date. */
export async function changeDate(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const id = z.uuid().safeParse(fd.get("id"));
  const date = z.iso.date().safeParse(fd.get("date"));
  if (!id.success || !date.success) return { error: "Pick the correct date." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("change_service_date", { p_log: id.data, p_date: date.data });
  if (error) return { error: error.code === "PGRST202" ? "Changing dates needs database update-0073. Run it from your To-Do first." : "Could not save. Try again." };
  if (!data.ok) return { error: data.error === "ALREADY_PAID" ? "This entry's commission is already on a final payslip, so its date can't change." : data.error === "INVALID_DATE" ? "Pick today or an earlier day." : errorText(data.error) };
  revalidatePath("/services");
  revalidatePath("/me");
  // update-0102: the whole visit (every merged line) moves with the main sale.
  const more = Number(data.moved ?? 1) > 1 ? ` with its ${Number(data.moved) - 1} merged line${Number(data.moved) === 2 ? "" : "s"}` : "";
  return { ok: `Moved to ${new Date(`${date.data}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}${more}.`, at: Date.now() };
}

/** update-0123: owners and the GM mark an old down payment as already used (e.g. settled on paper), so it stops showing. */
export async function settleDp(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const id = z.uuid().safeParse(fd.get("id"));
  const note = String(fd.get("note") ?? "").trim();
  if (!id.success) return { error: "Refresh the page and try again." };
  if (note.length < 3) return { error: "Say where it was used, e.g. balance paid on paper Nov 20." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("settle_down_payment", { p_log: id.data, p_note: note });
  if (error) return { error: error.code === "PGRST202" ? "This needs database update-0123. Ask the owner to run it." : "Could not save. Try again." };
  if (!data?.ok) return { error: data?.error === "NOT_FOUND" ? "This down payment is already used." : errorText(data?.error) };
  revalidatePath("/services");
  return { ok: "Marked as used. It no longer comes off the client's next bill.", at: Date.now() };
}

/** CHRIS Nov 27 (update-0085): mark or unmark an entry as the balance paid after a DP (commission on the full price). */
export async function toggleAfterDp(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const id = z.uuid().safeParse(fd.get("id"));
  if (!id.success) return { error: "Could not save. Try again." };
  const on = fd.get("on") === "1";
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_after_dp", { p_log: id.data, p_on: on });
  if (error) return { error: error.code === "PGRST202" ? "This needs database update-0085. Run it from your To-Do first." : "Could not save. Try again." };
  if (!data.ok) return { error: data.error === "ALREADY_PAID" ? "This entry's commission is already on a final payslip." : data.error === "NOT_A_BALANCE" ? "Only an amount below the list price can be a balance after a DP." : errorText(data.error) };
  revalidatePath("/services");
  revalidatePath("/me");
  return { ok: on ? `Balance after DP: commission is now ${centsToPhp(data.commission_cents)}.` : `Unmarked: commission is back to ${centsToPhp(data.commission_cents)}.`, at: Date.now() };
}

/** Owners: re-number a month's entries in order once its sales are final (update-0079). */
export async function renumberMonth(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const month = z.string().regex(/^\d{4}-\d{2}$/).safeParse(fd.get("month"));
  if (!month.success) return { error: "Pick a month." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("renumber_service_logs", { p_month: `${month.data}-01` });
  if (error) return { error: error.code === "PGRST202" ? "Entry numbers need database update-0079. Run it from your To-Do first." : "Could not re-number. Try again." };
  if (!data.ok) return { error: errorText(data.error) };
  revalidatePath("/services");
  return { ok: `${data.entries} entries re-numbered in order.`, at: Date.now() };
}

/** update-0095 (Geraldine's list, Nov 27): fix a misspelled client name on one entry, or (management) on all of that client's entries. */
export async function renameClient(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const id = z.uuid().safeParse(fd.get("id"));
  const name = String(fd.get("name") ?? "").trim().replace(/\s+/g, " ");
  if (!id.success) return { error: "Refresh the page and try again." };
  if (name.length < 2 || name.length > 120) return { error: "Type the client's full name." };
  const { data, error } = await (await createClient()).rpc("rename_service_client", { p_log: id.data, p_name: name, p_all: fd.get("all") === "1" });
  if (error) return { error: error.code === "PGRST202" ? "Fixing names needs database update-0095. Ask the owner to run it." : "Could not save. Try again." };
  if (!data?.ok) return { error: errorText(data?.error) };
  revalidatePath("/services"); revalidatePath("/services/clients"); revalidatePath("/services/packages");
  return { ok: data.changed > 1 ? `Fixed on ${data.changed} entries.` : "Name fixed.", at: Date.now() };
}

/** update-0095: owners and the GM move an entry to the right branch (its photos follow; commission unchanged). */
export async function changeBranch(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const id = z.uuid().safeParse(fd.get("id"));
  const branch = z.uuid().safeParse(fd.get("branch"));
  if (!id.success || !branch.success) return { error: "Pick the correct branch." };
  const { data, error } = await (await createClient()).rpc("change_service_branch", { p_log: id.data, p_branch: branch.data });
  if (error) return { error: error.code === "PGRST202" ? "Changing branches needs database update-0095. Ask the owner to run it." : "Could not save. Try again." };
  if (!data?.ok) return { error: data?.error === "ALREADY_PAID" ? "This entry's commission is already on a final payslip, so its branch can't change." : errorText(data?.error) };
  revalidatePath("/services"); revalidatePath("/me");
  const more = Number(data.moved ?? 1) > 1 ? ` The ${Number(data.moved) - 1} merged line${Number(data.moved) === 2 ? "" : "s"} moved with it.` : "";
  return { ok: `Branch changed.${more}`, at: Date.now() };
}

/** update-0103 (CHRIS Nov 28): change the account a visit's payment went to. */
export async function changePaidTo(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const id = z.uuid().safeParse(fd.get("id"));
  const to = z.enum(PAID_TO_VALUES).safeParse(fd.get("paid_to"));
  if (!id.success || !to.success) return { error: "Pick the account the payment was sent to." };
  const { data, error } = await (await createClient()).rpc("set_service_paid_to", { p_log: id.data, p_paid_to: to.data });
  if (error) return { error: error.code === "PGRST202" ? "This needs database update-0103. Ask the owner to run it." : "Could not save. Try again." };
  if (!data?.ok) return { error: errorText(data?.error) };
  revalidatePath("/services");
  return { ok: `Paid to ${paidToLabel(to.data)}.`, at: Date.now() };
}

/** update-0095: owners and the GM turn a package session saved as "No charge" into Paid ₱0 with its session commission. */
export async function fixPackageSession(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const id = z.uuid().safeParse(fd.get("id"));
  if (!id.success) return { error: "Refresh the page and try again." };
  const { data, error } = await (await createClient()).rpc("fix_package_session", { p_log: id.data });
  if (error) return { error: error.code === "PGRST202" ? "This needs database update-0095. Ask the owner to run it." : "Could not save. Try again." };
  if (!data?.ok) return { error: data?.error === "ALREADY_PAID" ? "Already on a final payslip." : errorText(data?.error) };
  revalidatePath("/services"); revalidatePath("/me");
  return { ok: `Now Paid ₱0 · commission ${centsToPhp(Number(data.commission_cents ?? 0))}.`, at: Date.now() };
}

/** update-0095: owners and the GM void a duplicate or wrong entry (kept on record as Rejected, earns nothing). */
export async function voidEntry(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const id = z.uuid().safeParse(fd.get("id"));
  const reason = String(fd.get("reason") ?? "").trim();
  if (!id.success) return { error: "Refresh the page and try again." };
  if (reason.length < 3) return { error: "Say why, e.g. logged twice, same as SL-271126-004." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("void_service_entry", { p_log: id.data, p_reason: reason });
  if (error) return { error: error.code === "PGRST202" ? "This needs database update-0095. Ask the owner to run it." : "Could not save. Try again." };
  if (!data?.ok) return { error: data?.error === "ALREADY_PAID" ? "Its commission is already on a final payslip, so it can't be removed." : errorText(data?.error) };
  // update-0101: removing a sale removes the meds / add-ons merged into it too.
  for (const c of await mergedLines(supabase, [id.data])) await supabase.rpc("void_service_entry", { p_log: c, p_reason: `With the main sale: ${reason}`.slice(0, 300) });
  revalidatePath("/services"); revalidatePath("/me");
  return { ok: "Removed. It stays on record as Rejected and no longer counts in sales or commission.", at: Date.now() };
}

type Sb = Awaited<ReturnType<typeof createClient>>;
/** update-0101: the meds / add-on lines merged into these sales (none before update-0101). */
async function mergedLines(supabase: Sb, mains: string[], state?: string): Promise<string[]> {
  if (!mains.length) return [];
  let q = supabase.from("service_logs").select("id").in("merged_into", mains);
  if (state) q = q.eq("state", state); else q = q.neq("state", "REJECTED");
  const { data, error } = await q;
  return error ? [] : ((data ?? []) as { id: string }[]).map((r) => r.id);
}

const MERGE_ERR: Record<string, string> = {
  NOT_SAME_VISIT: "Only entries of the same client, day and branch can be merged.",
  MAIN_IS_MEDS: "Merge the meds into the service, not the other way round.",
  MAIN_IS_MERGED: "That sale is already part of another entry.",
  REJECTED: "A removed or rejected entry can't be merged.",
};

/** update-0101 (CHRIS Nov 28): a meds / add-on line goes under the main sale; the main sale's SL number stays. */
export async function mergeEntry(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const main = z.uuid().safeParse(fd.get("main"));
  const line = z.uuid().safeParse(fd.get("line"));
  if (!main.success || !line.success) return { error: "Refresh the page and try again." };
  const { data, error } = await (await createClient()).rpc("merge_service_entry", { p_main: main.data, p_line: line.data });
  if (error) return { error: error.code === "PGRST202" ? "Merging needs database update-0101. Ask the owner to run it." : "Could not merge. Try again." };
  if (!data?.ok) return { error: MERGE_ERR[data?.error] ?? errorText(data?.error) };
  revalidatePath("/services");
  return { ok: `Merged into ${data.log_no ?? "the main sale"}.`, at: Date.now() };
}

export async function separateEntry(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const line = z.uuid().safeParse(fd.get("line"));
  if (!line.success) return { error: "Refresh the page and try again." };
  const { data, error } = await (await createClient()).rpc("separate_service_entry", { p_line: line.data });
  if (error) return { error: error.code === "PGRST202" ? "This needs database update-0101. Ask the owner to run it." : "Could not save. Try again." };
  if (!data?.ok) return { error: errorText(data?.error) };
  revalidatePath("/services");
  return { ok: `Separated as ${data.log_no}.`, at: Date.now() };
}
