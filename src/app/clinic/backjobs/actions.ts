"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { errorText } from "@/lib/access";

export type TagState = { ok?: string; error?: string } | undefined;
const Tag = z.object({ log: z.uuid(), staff: z.union([z.uuid(), z.literal("")]), reason: z.union([z.string().regex(/^[A-Z_]{2,20}$/), z.literal("")]) });

/** Change a backjob's tag (update-0088): who did the first treatment and what needed fixing. Owners and the GM. */
export async function retagBackjob(_prev: TagState, fd: FormData): Promise<TagState> {
  const p = Tag.safeParse({ log: fd.get("log"), staff: fd.get("staff") ?? "", reason: fd.get("reason") ?? "" });
  if (!p.success) return { error: "Pick who did the first treatment and what needed fixing." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("tag_backjob", { p_log: p.data.log, p_staff: p.data.staff || null, p_reason: p.data.reason || null, p_note: null, p_original: null });
  if (error) return { error: error.code === "PGRST202" ? "Backjob tracking needs database update-0088. Ask the owner to run it." : "Could not save. Try again." };
  if (!data?.ok) return { error: errorText(data?.error) };
  revalidatePath("/clinic/backjobs");
  return { ok: "Saved." };
}

export type CaseState = { ok?: string; error?: string; n?: number } | undefined;
const Stage = z.object({
  id: z.uuid(),
  status: z.enum(["OPEN", "ASKED_TO_VISIT", "RETURNED", "REFERRED_DOCTOR", "REFUND_QUITCLAIM", "RESOLVED", "NO_RESPONSE"]),
  resolution: z.string().trim().max(500),
  refund: z.string().trim().regex(/^$|^\d{1,7}(\.\d{1,2})?$/),
  date: z.union([z.iso.date(), z.literal("")]),
});

/**
 * Move a backjob case to a stage (update-0125, CHRIS Dec 9): asked to visit, returned to clinic (logs a numbered return
 * visit on the day picked), referred to doctor, or close it: refund with quitclaim (amount), resolved / client satisfied,
 * client stopped responding. Owners and the GM.
 */
export async function updateCase(prev: CaseState, fd: FormData): Promise<CaseState> {
  const n = (prev?.n ?? 0) + 1;
  const p = Stage.safeParse({ id: fd.get("id"), status: fd.get("status"), resolution: fd.get("resolution") ?? "", refund: String(fd.get("refund") ?? "").replace(/[₱,\s]/g, ""), date: fd.get("date") ?? "" });
  if (!p.success) return { error: "Check the stage, the note (up to 500 letters), the date and the refund amount.", n };
  const closing = ["REFUND_QUITCLAIM", "RESOLVED", "NO_RESPONSE"].includes(p.data.status);
  if (closing && p.data.resolution.length < 3) return { error: "Write what was done before closing the case.", n };
  const cents = p.data.refund ? Math.round(Number(p.data.refund) * 100) : null;
  if (p.data.status === "REFUND_QUITCLAIM" && !cents) return { error: "Type the refund amount.", n };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("backjob_case_stage", { p_case: p.data.id, p_stage: p.data.status, p_note: p.data.resolution || null,
    p_refund_cents: p.data.status === "REFUND_QUITCLAIM" ? cents : null, p_visit_date: p.data.date || null });
  if (error) return { error: error.code === "PGRST202" ? "Backjob stages need database update-0125. Ask the owner to run it." : "Could not save. Try again.", n };
  if (!data?.ok) return { error: errorText(data?.error), n };
  revalidatePath("/clinic/backjobs");
  revalidatePath("/focus");
  return { ok: closing ? "Case closed." : p.data.status === "RETURNED" ? "Return visit logged." : "Saved.", n };
}

/** Remove a backjob tag made by mistake (update-0125): only while the client hasn't come back for it. */
export async function untagCase(_prev: CaseState, fd: FormData): Promise<CaseState> {
  const id = z.uuid().safeParse(fd.get("id"));
  if (!id.success) return { error: "Refresh the page and try again." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("untag_sale_backjob", { p_case: id.data });
  if (error) return { error: "Could not remove it. Try again." };
  if (!data?.ok) return { error: errorText(data?.error) };
  revalidatePath("/clinic/backjobs");
  revalidatePath("/services");
  revalidatePath("/sales/log");
  return { ok: "Tag removed." };
}

export type SaleTagState = { ok?: string; error?: string; n?: number } | undefined;
const SaleTag = z.object({ log: z.uuid(), reason: z.string().regex(/^[A-Z_]{2,20}$/), note: z.string().trim().min(3).max(200) });

/**
 * Tag a sale as a backjob (update-0125, CHRIS Dec 9): what needs fixing and a short reason, both required. Opens a case on
 * the Backjob log and notifies the sale's Done by (the Lead or Solo). Owners and the GM. Commission is not touched.
 */
export async function tagSale(prev: SaleTagState, fd: FormData): Promise<SaleTagState> {
  const n = (prev?.n ?? 0) + 1;
  const p = SaleTag.safeParse({ log: fd.get("log"), reason: fd.get("reason") ?? "", note: fd.get("note") ?? "" });
  if (!p.success) return { error: !fd.get("reason") ? "Pick what needs fixing." : "Write a short reason (3 to 200 letters).", n };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("tag_sale_backjob", { p_log: p.data.log, p_reason: p.data.reason, p_note: p.data.note });
  if (error) return { error: error.code === "PGRST202" ? "Backjob tags need database update-0125. Ask the owner to run it." : "Could not save. Try again.", n };
  if (!data?.ok) return { error: errorText(data?.error), n };
  revalidatePath("/services");
  revalidatePath("/clinic/backjobs");
  revalidatePath("/sales/log");
  return { ok: "Tagged as a backjob. Done by was notified.", n };
}
