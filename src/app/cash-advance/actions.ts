"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { errorText } from "@/lib/access";
import { isIsoDate } from "@/lib/dates";

/** Cash advances (v1.21.0, update-0136). Every rule is checked again in the database. */
export type CaState = { ok?: string; error?: string; n?: number } | undefined;

const cents = (v: FormDataEntryValue | null): number | null | "bad" => {
  const t = String(v ?? "").replace(/[,₱\s]/g, "");
  if (!t) return null;
  return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : "bad";
};
const NEEDS_SQL = "The owner needs to run update-0136 in Supabase first.";
const failed = (code?: string) => (code === "PGRST202" || code === "42P01" || code === "42883" ? NEEDS_SQL : "Could not save. Try again.");
const ON = new Set(["FIRST", "SECOND", "BOTH"]);
const done = () => { revalidatePath("/cash-advance"); revalidatePath("/payslips"); revalidatePath("/payroll"); revalidatePath("/people", "layout"); };
const id = (fd: FormData, k = "id") => z.uuid().safeParse(String(fd.get(k) ?? ""));

async function call(fn: string, args: Record<string, unknown>, n: number, ok: string): Promise<CaState> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { error: failed(error.code), n };
  if (!data?.ok) return { error: errorText(data?.error), n };
  done();
  return { ok, n };
}

/** Staff: ask for a cash advance. */
export async function requestCashAdvance(prev: CaState, fd: FormData): Promise<CaState> {
  const n = (prev?.n ?? 0) + 1;
  const amount = cents(fd.get("amount")), per = cents(fd.get("per_cutoff"));
  const on = String(fd.get("deduct_on") ?? ""), reason = String(fd.get("reason") ?? "").trim();
  if (amount === "bad" || !amount) return { error: "Type the amount in pesos, like 5000.", n };
  if (per === "bad" || !per) return { error: "Type how much to deduct each payslip, like 1000.", n };
  if (per > amount) return { error: "The deduction per payslip can't be more than the cash advance.", n };
  if (!ON.has(on)) return { error: "Choose when it is deducted.", n };
  if (reason.length < 3) return { error: "Write a short reason.", n };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("request_cash_advance", { p_amount_cents: amount, p_reason: reason, p_deduct_on: on, p_per_cutoff_cents: per });
  if (error) return { error: failed(error.code), n };
  if (!data?.ok) return { error: errorText(data?.error), n };
  done();
  return { ok: data.over_limit
    ? "Sent. It is more than the usual 1 month of basic pay, so management will look at it closely. You'll get a notice with their answer."
    : "Sent. An owner or the General Manager will decide, and you'll get a notice.", n };
}

/** Staff: confirm the amount handed over, or say it is different. */
export async function confirmCashAdvance(prev: CaState, fd: FormData): Promise<CaState> {
  const n = (prev?.n ?? 0) + 1;
  const c = id(fd);
  if (!c.success) return { error: "Refresh the page and try again.", n };
  const ok = fd.get("decision") === "yes";
  const note = String(fd.get("note") ?? "").trim();
  if (!ok && note.length < 3) return { error: "Write what you received, so management can check.", n };
  return call("confirm_cash_advance", { p_id: c.data, p_ok: ok, p_note: ok ? null : note }, n,
    ok ? "Thank you. Confirmed." : "Sent to management. They will check and record it again.");
}

/** Staff: ask to skip the deduction on this or the next payslip. */
export async function requestSkip(prev: CaState, fd: FormData): Promise<CaState> {
  const n = (prev?.n ?? 0) + 1;
  const period = String(fd.get("period") ?? ""), reason = String(fd.get("reason") ?? "").trim();
  if (!isIsoDate(period)) return { error: "Choose the payslip.", n };
  if (reason.length < 3) return { error: "Write a short reason.", n };
  return call("request_ca_skip", { p_period_start: period, p_reason: reason }, n, "Sent. You'll get a notice with the answer.");
}

/** Withdraw a request (staff), or cancel one not handed over yet (management). Works for skips too. */
export async function cancelCa(prev: CaState, fd: FormData): Promise<CaState> {
  const n = (prev?.n ?? 0) + 1;
  const c = id(fd);
  if (!c.success) return { error: "Refresh the page and try again.", n };
  return call("cancel_cash_advance", { p_id: c.data }, n, "Cancelled.");
}

/** Management: approve (amount, deduction) or decline with a note. */
export async function decideCashAdvance(prev: CaState, fd: FormData): Promise<CaState> {
  const n = (prev?.n ?? 0) + 1;
  const c = id(fd);
  if (!c.success) return { error: "Refresh the page and try again.", n };
  const approve = fd.get("decision") === "approve";
  const note = String(fd.get("note") ?? "").trim();
  if (!approve) {
    if (note.length < 3) return { error: "Write why, so they know.", n };
    return call("decide_cash_advance", { p_id: c.data, p_approve: false, p_amount_cents: null, p_per_cutoff_cents: null, p_deduct_on: null, p_note: note }, n, "Declined with your note. They were told.");
  }
  const amount = cents(fd.get("amount")), per = cents(fd.get("per_cutoff"));
  const on = String(fd.get("deduct_on") ?? "");
  if (amount === "bad" || !amount) return { error: "Type the approved amount in pesos.", n };
  if (per === "bad" || !per || per > amount) return { error: "Type the deduction per payslip (not more than the amount).", n };
  if (!ON.has(on)) return { error: "Choose when it is deducted.", n };
  return call("decide_cash_advance", { p_id: c.data, p_approve: true, p_amount_cents: amount, p_per_cutoff_cents: per, p_deduct_on: on, p_note: note || null }, n,
    "Approved. They were told. Record the hand-over below once the money is given.");
}

/** Management: add a cash advance for someone (approved; hand it over next). */
export async function addCashAdvance(prev: CaState, fd: FormData): Promise<CaState> {
  const n = (prev?.n ?? 0) + 1;
  const emp = id(fd, "employee");
  if (!emp.success) return { error: "Choose the employee.", n };
  const amount = cents(fd.get("amount")), per = cents(fd.get("per_cutoff"));
  const on = String(fd.get("deduct_on") ?? ""), note = String(fd.get("note") ?? "").trim();
  if (amount === "bad" || !amount) return { error: "Type the amount in pesos.", n };
  if (per === "bad" || !per || per > amount) return { error: "Type the deduction per payslip (not more than the amount).", n };
  if (!ON.has(on)) return { error: "Choose when it is deducted.", n };
  return call("add_cash_advance", { p_employee: emp.data, p_amount_cents: amount, p_per_cutoff_cents: per, p_deduct_on: on, p_note: note || null }, n,
    "Added as approved. Record the hand-over below once the money is given.");
}

/** Management: record the money handed over or transferred. */
export async function giveCashAdvance(prev: CaState, fd: FormData): Promise<CaState> {
  const n = (prev?.n ?? 0) + 1;
  const c = id(fd);
  if (!c.success) return { error: "Refresh the page and try again.", n };
  const amount = cents(fd.get("amount"));
  const on = String(fd.get("given_on") ?? ""), method = String(fd.get("method") ?? ""), first = String(fd.get("first") ?? "");
  if (amount === "bad" || !amount) return { error: "Type the amount handed over, in pesos.", n };
  if (!isIsoDate(on)) return { error: "Pick the day it was given.", n };
  if (method !== "CASH" && method !== "TRANSFER") return { error: "Choose cash or transfer.", n };
  return call("give_cash_advance", { p_id: c.data, p_amount_cents: amount, p_given_on: on, p_method: method,
    p_note: String(fd.get("note") ?? "").trim() || null, p_first_period: isIsoDate(first) ? first : null }, n,
    "Recorded. They got a notice to confirm the amount; deductions start once they do.");
}

/** Management: change the deduction per payslip, paydays or first payslip. */
export async function setTerms(prev: CaState, fd: FormData): Promise<CaState> {
  const n = (prev?.n ?? 0) + 1;
  const c = id(fd);
  if (!c.success) return { error: "Refresh the page and try again.", n };
  const per = cents(fd.get("per_cutoff")), on = String(fd.get("deduct_on") ?? ""), first = String(fd.get("first") ?? "");
  if (per === "bad" || !per) return { error: "Type the deduction per payslip.", n };
  if (!ON.has(on)) return { error: "Choose when it is deducted.", n };
  return call("set_cash_advance_terms", { p_id: c.data, p_per_cutoff_cents: per, p_deduct_on: on, p_first_period: isIsoDate(first) ? first : null }, n,
    "Saved. Draft payslips are updated.");
}

/** Management: money paid back in cash, outside payroll. */
export async function recordPayment(prev: CaState, fd: FormData): Promise<CaState> {
  const n = (prev?.n ?? 0) + 1;
  const c = id(fd);
  if (!c.success) return { error: "Refresh the page and try again.", n };
  const amount = cents(fd.get("amount")), on = String(fd.get("paid_on") ?? "");
  if (amount === "bad" || !amount) return { error: "Type the amount paid, in pesos.", n };
  if (!isIsoDate(on)) return { error: "Pick the day it was paid.", n };
  return call("record_cash_advance_payment", { p_id: c.data, p_amount_cents: amount, p_paid_on: on, p_note: String(fd.get("note") ?? "").trim() || null }, n,
    "Payment saved. The balance is updated.");
}

/** Management: decide a skip request. */
export async function decideSkip(prev: CaState, fd: FormData): Promise<CaState> {
  const n = (prev?.n ?? 0) + 1;
  const c = id(fd);
  if (!c.success) return { error: "Refresh the page and try again.", n };
  const approve = fd.get("decision") === "approve", note = String(fd.get("note") ?? "").trim();
  if (!approve && note.length < 3) return { error: "Write why, so they know.", n };
  return call("decide_ca_skip", { p_id: c.data, p_approve: approve, p_note: note || null }, n,
    approve ? "Skipped. No deduction on that payslip; they were told." : "Declined with your note.");
}

/** Management: skip one payslip's deduction for someone directly. */
export async function skipCutoff(prev: CaState, fd: FormData): Promise<CaState> {
  const n = (prev?.n ?? 0) + 1;
  const emp = id(fd, "employee"), period = String(fd.get("period") ?? "");
  if (!emp.success) return { error: "Refresh the page and try again.", n };
  if (!isIsoDate(period)) return { error: "Choose the payslip.", n };
  return call("skip_ca_cutoff", { p_employee: emp.data, p_period_start: period, p_note: String(fd.get("note") ?? "").trim() || null }, n,
    "Skipped. No deduction on that payslip; they were told.");
}

/** Management: note an SSS loan (not deducted until Accounting confirms). */
export async function saveSssLoan(prev: CaState, fd: FormData): Promise<CaState> {
  const n = (prev?.n ?? 0) + 1;
  const emp = id(fd, "employee");
  if (!emp.success) return { error: "Choose the employee.", n };
  const amount = cents(fd.get("amount")), schedule = String(fd.get("schedule") ?? "FIRST");
  if (amount === "bad") return { error: "Type the amount in pesos, or leave it empty.", n };
  if (!ON.has(schedule)) return { error: "Choose the payday.", n };
  return call("save_sss_loan", { p_employee: emp.data, p_amount_cents: amount, p_schedule: schedule, p_note: String(fd.get("note") ?? "").trim() || null }, n,
    "Saved. Their payslips now carry the SSS loan note.");
}

export async function endSssLoan(prev: CaState, fd: FormData): Promise<CaState> {
  const n = (prev?.n ?? 0) + 1;
  const c = id(fd);
  if (!c.success) return { error: "Refresh the page and try again.", n };
  return call("end_sss_loan", { p_id: c.data }, n, "Removed.");
}
