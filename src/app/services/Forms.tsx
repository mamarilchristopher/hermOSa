"use client";
import { pick } from "@/lib/decision";
import { BACKJOB_REASONS } from "@/lib/backjobs";
import { useActionState, useEffect, useRef, useState } from "react";
import { changePaidTo, addService, approveMany, changeBranch, changeDate, fixPackageSession, renameClient, voidEntry, renumberMonth, decideLog, logService, settleDp, toggleAfterDp, mergeEntry, separateEntry, type ActionState } from "./actions";
import { isDpService, previewCommission, type CommissionType } from "@/lib/commission";
import { serviceLabel } from "@/lib/visit";
import { centsToPhp } from "@/lib/csv";
import { PhotoGroup, usePhotoSlots } from "./PhotoSlots";
import { WaiverAutofill } from "./WaiverAutofill";
import { matchBooking, nameKey, type WaiverFill } from "@/lib/waiverRead";
import { ProofGroup, useProofSlots } from "./PaymentProof";
import { PAID_TO, PAID_TO_WARNING } from "@/lib/paidTo";
import { promoItemLabel, promoOf, promoServiceIds, type PromoOptions } from "@/lib/promoTrack";
import { glowKeyOf } from "@/lib/glowUp";
import { payStatus, planDues, sessionsUnlocked } from "@/lib/promoPay";
import { packageRecord, type PackageLine } from "@/lib/packages";
import { dpDay, dpFor, type OpenDp } from "@/lib/downPayments";
import { IconCheck, IconCheckCircle, IconPlus, IconWarning, IconX } from "@/components/Icons";

type Opt = { id: string; name: string; eligible?: boolean; here?: boolean; at?: string[]; atHere?: boolean; price?: number | null; commission?: number | null; sessions?: number[] | null };

/**
 * A bundle session's label in the Session No. list: "1", "2", … "11 · free".
 * CHRIS Nov 27: no preset prices per session (clients pay differently depending on the promo they availed),
 * so the list only says which sessions are the free ones; staff type what the client paid.
 */
function sessionLabel(i: number, list: number[], name: string): string {
  const free = Number(/\+(\d+)/.exec(name)?.[1] ?? 0);
  return `${i + 1}${free && i >= list.length - free ? " · free" : ""}`;
}



const KINDS = [
  { v: "PAID", label: "Paid" },
  // CHRIS Nov 28 (v0.103.2): a session of a package the client already paid for in full: ₱0, no payment questions,
  // the usual session commission. Saved as Paid ₱0.
  { v: "PACKAGE", label: "Fully paid package" },
  { v: "BACKJOB", label: "Backjob" },
  { v: "CHECKUP", label: "Check-up" },
  { v: "NO_CHARGE", label: "No charge" },
] as const;
type Kind = (typeof KINDS)[number]["v"];

/** Staff phone test (CHRIS Nov 26): the result pops up so nobody misses it. */
function TestPopup({ s }: { s: ActionState }) {
  const [closedAt, setClosedAt] = useState<number | undefined>(undefined);
  const pass = !!s?.ok?.startsWith("✅");
  const fail = !!s?.ok?.startsWith("Test saved, but");
  if ((!pass && !fail) || closedAt === s?.at) return null;
  return (
    <div className="modal-back" role="dialog" aria-modal="true" onClick={() => setClosedAt(s?.at)}>
      <div className={`card modal test-popup ${pass ? "pass" : "fail"}`} onClick={(e) => e.stopPropagation()}>
        <div className={`test-popup-icon ${pass ? "ok" : "warn"}`} aria-hidden>{pass ? <IconCheckCircle size={46} /> : <IconWarning size={46} />}</div>
        <h2>{pass ? "Your service logging feature is working correctly." : "Almost there"}</h2>
        {!pass && <p>{s!.ok!.replace("Test saved, but it isn't complete yet: ", "Your test was saved, but: ")}</p>}
        <button type="button" onClick={() => setClosedAt(s?.at)}>OK</button>
      </div>
    </div>
  );
}

function Msg({ s }: { s: ActionState }) {
  if (s?.error) return <div className="notice error">{s.error}</div>;
  if (s?.ok?.startsWith("Test saved, but")) return <><TestPopup s={s} /><div className="notice warn">{s.ok}</div></>;
  if (s?.ok?.startsWith("✅")) return <><TestPopup s={s} /><div className="notice ok test-pass"><strong>{s.ok}</strong></div></>;
  if (s?.ok) return <div className="notice ok">{s.ok}</div>;
  return null;
}

/** Meds dropdown (CHRIS Nov 26, update-0069): None, the package free, the package, Clindamycin only, Mupirocin only. */
export type MedsOpt = { id: string; name: string; price: number };
function medsChoices(meds: MedsOpt[]): { v: string; label: string }[] {
  const find = (re: RegExp) => meds.find((m) => re.test(m.name));
  const find1 = (re: RegExp) => meds.find((m) => re.test(m.name) && !/package/i.test(m.name));
  const pack = find(/package/i), clinda = find1(/clinda/i), mupi = find1(/mupi/i);
  const out = [{ v: "", label: "None" }];
  if (pack) out.push({ v: `free:${pack.id}`, label: "Meds Package Free" }, { v: pack.id, label: `Meds Package ${centsToPhp(pack.price)}` });
  if (clinda) out.push({ v: clinda.id, label: `Clindamycin only ${centsToPhp(clinda.price)}` });
  if (mupi) out.push({ v: mupi.id, label: `Mupirocin only ${centsToPhp(mupi.price)}` });
  return out;
}

/** CHRIS Nov 26 (v0.80.1): on "All branches" the entry form asks which branch first. Photos upload into the branch's
 *  folder, so switching the branch starts the form over (the key). Staff at one branch never see the picker. */
export function BranchEntryForm({ branches, start, employees, waiting = [], ...rest }: Omit<Parameters<typeof EntryForm>[0], "branch" | "employees" | "waiting" | "branchName"> & {
  branches: { id: string; name: string }[]; start: string; employees: (Opt & { branch: string })[]; waiting?: (FromBooking & { branch: string })[];
}) {
  const [picked, setB] = useState(start);
  // One branch to log for: always that one (the state can be stale after switching from All branches).
  const b = branches.length === 1 ? branches[0].id : branches.some((x) => x.id === picked) ? picked : "";
  // update-0097: where each person timed in today (empty = not yet); home branch only matters for other days.
  const people = employees.map(({ branch, ...e }) => ({ ...e, here: branch === b, atHere: !!e.at?.includes(b) }));
  return (
    <>
      {branches.length > 1 && (
        <div className="field">
          <span className="field-label">Branch</span>
          <div className="segmented choice branch-choice" role="radiogroup" aria-label="Branch">
            {branches.map((x) => (
              <button type="button" key={x.id} role="radio" aria-checked={b === x.id} className={b === x.id ? "on" : ""} onClick={() => setB(x.id)}>{x.name.replace(/ \(.*\)$/, "")}</button>
            ))}
          </div>
          {!b && <span className="small muted">Pick the branch where the service was done.</span>}
        </div>
      )}
      {b && <EntryForm key={b} branch={b} employees={people} branchName={branches.find((x) => x.id === b)?.name} waiting={waiting.filter((w) => w.branch === b)} {...rest} />}
    </>
  );
}

/** Add-ons (CHRIS Nov 26, update-0080): extras sold with a service, e.g. L-Carnitine with a Lux Queen drip. */
export type AddonOpt = { id: string; name: string; price: number | null };
type AddonRow = { service: string; amount: string };
/** update-0093 (CHRIS Nov 27): another service the same client had in this visit, with the usual commission rules. */
type MoreRow = { service: string; amount: string; note: string };

/** update-0091 (CHRIS Nov 27): the booking this sale is logged from (tapped on Bookings), so the visit isn't recorded twice. */
export type FromBooking = { id: string; fbName: string; waiverName: string | null; serviceId: string | null };

export function EntryForm({ branch, date, today, services, employees, noCommission = false, photosOptional = false, meds = [], addons = [], promos = null, booking = null, packages = [], downPayments = [] }: { branch: string; date: string; today?: string; services: Opt[]; employees: Opt[]; noCommission?: boolean; photosOptional?: boolean; meds?: MedsOpt[]; addons?: AddonOpt[]; promos?: PromoOptions | null; booking?: FromBooking | null; packages?: PackageLine[]; downPayments?: OpenDp[] }) {
export function EntryForm({ branch, date, today, services, employees, noCommission = false, photosOptional = false, meds = [], addons = [], promos = null, booking = null, packages = [], waiting = [], branchName }: { branch: string; date: string; today?: string; services: Opt[]; employees: Opt[]; noCommission?: boolean; photosOptional?: boolean; meds?: MedsOpt[]; addons?: AddonOpt[]; promos?: PromoOptions | null; booking?: FromBooking | null; packages?: PackageLine[]; waiting?: FromBooking[]; branchName?: string }) {
  // CHRIS Nov 26: owners and the GM pick the service date (default today) to batch-log older days; it stays set between saves.
  const [day, setDay] = useState(today ?? date);
  const [state, action, pending] = useActionState(logService, undefined);
  // CHRIS Nov 26: no Lead/Assist/Solo choice. "Done by" is the lead; a commission-based lead may add an assistant (default None).
  const [kind, setKind] = useState<Kind>("PAID");
  const fullyPaid = kind === "PACKAGE";
  const paid = kind === "PAID" || fullyPaid;
  const [bjReason, setBjReason] = useState("");
  const [bjStaff, setBjStaff] = useState("");
  const [amount, setAmount] = useState("");
  const [paidTo, setPaidTo] = useState("");
  const [who, setWho] = useState("");
  // Controlled so the fields survive a "log it anyway?" round trip (React resets uncontrolled fields after an action).
  const [service, setService] = useState(booking?.serviceId ?? "");
  const [partner, setPartner] = useState("");
  const [client, setClient] = useState(booking ? booking.waiverName ?? booking.fbName : "");
  // "Same Facebook and waiver name?" (ticked by default). Unticked, the waiver name is typed and takes priority in all records.
  const [sameName, setSameName] = useState(!booking?.waiverName);
  const [priceNote, setPriceNote] = useState("");
  const [share, setShare] = useState(false);
  const [note, setNote] = useState("");
  const [session, setSession] = useState("1");
  const [med, setMed] = useState("");
  const [extras, setExtras] = useState<AddonRow[]>([]);
  const [more, setMore] = useState<MoreRow[]>([]);
  const [afterDp, setAfterDp] = useState(false); // update-0085: balance paid after a down payment
  // update-0123 (CHRIS Dec 7): the service a down payment is for; and whether to take the client's unused DP off this bill.
  const [dpForSvc, setDpForSvc] = useState("");
  const [useDp, setUseDp] = useState(true);
  const [double, setDouble] = useState(false); // update-0095: a double dose uses 2 sessions of the package
  // update-0087: the client's promo for a promo item ("" = not picked, "new" = starts the promo with this visit).
  const [promoClient, setPromoClient] = useState("");
  // update-0091: on an installment promo, the new client's plan (1 = full payment).
  const [payPlan, setPayPlan] = useState("1");
  // CHRIS Nov 27 (update-0091): "Service has before and after photo?" ticked by default; unticked, only the waiver is needed.
  const [hasBa, setHasBa] = useState(true);
  const [contact, setContact] = useState("");
  const photos = usePhotoSlots(branch);
  const proofs = useProofSlots(branch); // update-0075: optional proof of payment
  const form = useRef<HTMLFormElement>(null);
  // v1.4.0 (CHRIS Dec 5): Scan waiver fills what it can read; unclear fields stay blank, marked "Please confirm", and the
  // entry can't be saved until each is filled in (or confirmed as is). A walk-in whose waiver names an arrived booking is
  // linked to that booking (booking-centric receiving).
  const [asks, setAsks] = useState<string[]>([]);
  const [scanWritten, setScanWritten] = useState<Record<string, string>>({});
  const [scanSum, setScanSum] = useState<{ filled: string[]; confirm: string[]; info: string[]; warnings: string[] } | null>(null);
  const [scanBooking, setScanBooking] = useState<FromBooking | null>(null);
  const [scanKey, setScanKey] = useState(0);
  const askSnap = useRef<Record<string, string>>({});
  useEffect(() => {
    if (state?.ok) {
      form.current?.reset();
      form.current?.querySelector('input[name="confirm"]')?.remove();
      setAmount(""); setPaidTo("");
      setKind("PAID");
      setWho("");
      setService(""); setPartner(""); setClient(booking ? (sameName ? booking.fbName : client) : ""); setPriceNote(""); setShare(false); setNote(""); setSession("1"); setMed(""); setExtras([]); setMore([]); setAfterDp(false); setDpForSvc(""); setUseDp(true); setDouble(false); setPromoClient(""); setContact(""); setPayPlan("1"); setHasBa(true);
      photos.reset();
      proofs.reset();
      setAsks([]); setScanWritten({}); setScanSum(null); setScanBooking(null); setScanKey((k) => k + 1);
    }
  }, [state]);
  // A field marked "Please confirm" is confirmed once staff change it.
  const askNow: Record<string, string> = { client, service, amount, lead: who, assist: partner, addons: JSON.stringify(extras), date: day };
  useEffect(() => {
    if (!asks.length) return;
    const left = asks.filter((k) => askNow[k] === askSnap.current[k]);
    if (left.length !== asks.length) setAsks(left);
  }, [client, service, amount, who, partner, extras, day]);
  const person = employees.find((e) => e.id === who);
  const partnerEmp = employees.find((e) => e.id === partner);
  const cents = fullyPaid ? 0 : Math.round(Number(amount.replace(/[,₱\s]/g, "")) * 100) || 0;
  // update-0106 (CHRIS Nov 28): a backjob shows the service price, editable down to ₱0 (often free). No commission.
  const backjob = kind === "BACKJOB";
  const amountTyped = amount.trim() !== "";
  // Staff may date a backjob up to 60 days back.
  const backjobMin = (() => { const d = new Date(`${today ?? date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 60); return d.toISOString().slice(0, 10); })();
  const svc = services.find((x) => x.id === service);
  // update-0087: a promo item (a session or the payment line) and the clients on that promo.
  const pm = svc ? promoOf(svc.id, promos) : null;
  const promoIds = promoServiceIds(promos);
  // Fully paid package: only package sessions (bundles and promo sessions), never a promo's payment line.
  const isPackage = (s: Opt) => !!s.sessions?.length || !!promoOf(s.id, promos)?.part;
  const svcList = fullyPaid ? services.filter(isPackage) : services;
  // v1.18.0: a Glow Up Year plan (fixed schedule, papers to print, paid in full).
  const glowKey = pm ? glowKeyOf(pm.promo.parts) : null;
  const pmClients = pm ? (promos?.clients ?? []).filter((c) => c.promo_id === pm.promo.id) : [];
  const pc = pmClients.find((c) => c.id === promoClient) ?? null;
  const pmUsed = pc && svc ? pc.used[svc.id] ?? 0 : 0;
  const pmBalance = pm ? (pc ? Math.max(0, pc.price_cents - pc.paid_cents) : pm.promo.price_cents) : 0;
  const pmDone = pm?.part ? pmUsed >= pm.part.sessions : false;
  const pmInstall = !!pm && pm.promo.pay_options === "INSTALLMENT" && (pm.promo.max_payments ?? 0) >= 2;
  const pmGated = !!pm && !!pm.promo.pay_options && !!pm.promo.pay_service_id;
  const pmUsedAll = pc ? Object.values(pc.used).reduce((a, b) => a + b, 0) : 0;
  const pmUnlocked = pc && pm ? sessionsUnlocked(pm.promo.sessions ?? pmUsedAll, pc.paid_cents, pc.price_cents) : 0;
  const pmPay = pc && pmInstall ? payStatus(pc.price_cents, pc.payments ?? 1, pc.start_on, pc.paid_cents, today ?? date) : null;
  /** Picking the client's promo fills in their name, their next session and its amount. */
  function pickPromoClient(v: string, sv = svc) {
    setPromoClient(v);
    const m = sv ? promoOf(sv.id, promos) : null;
    if (!m || !sv) return;
    const c = (promos?.clients ?? []).find((x) => x.id === v);
    if (c) setClient(c.client);
    const used = c ? c.used[sv.id] ?? 0 : 0;
    if (m.pay) {
      // update-0091: a client on installments pays their next payment; a new one their first (or the full price).
      const bal = c ? Math.max(0, c.price_cents - c.paid_cents) : m.promo.price_cents;
      const plan = c ? c.payments ?? 1 : Number(payPlan) || 1;
      const nextAmt = plan > 1 ? (c ? payStatus(c.price_cents, plan, c.start_on, c.paid_cents, c.start_on).next?.amount ?? bal : planDues(m.promo.price_cents, plan, "2000-01-01")[0].amount) : bal;
      setAmount(nextAmt > 0 ? String(nextAmt / 100) : ""); return;
    }
    if (sv.sessions?.length) { const n = Math.min(sv.sessions.length, used + 1); setSession(String(n)); setAmount(String((sv.sessions[n - 1] ?? 0) / 100)); return; }
    setSession("1"); setAmount("0");
  }
  /** Picking a service: list price, the client's next bundle session, or the promo's session (also used by Scan waiver). */
  function chooseService(id: string, name = client) {
    setService(id);
    const next = services.find((x) => x.id === id);
    // A promo item: the client's promo decides the session and amount (update-0087).
    setPromoClient("");
    const nm = next ? promoOf(next.id, promos) : null;
    if (nm) {
      const list = (promos?.clients ?? []).filter((c) => c.promo_id === nm.promo.id);
      if (list.length === 0 && nm.promo.state === "APPROVED") pickPromoClient("new", next);
      else { setAmount(nm.pay ? "" : nm.part && next?.sessions?.length ? "" : "0"); }
      return;
    }
    // A bundle: the client's next session if they already have a package record, else session 1.
    // CHRIS Nov 27: the amount is left empty: staff type what this client paid (it varies by promo).
    if (next?.sessions?.length) {
      const rec = packageRecord(packages, name, next.id);
      setSession(String(rec ? Math.min(next.sessions.length, rec.last + 1) : Number(session) <= next.sessions.length ? Number(session) : 1));
      setAmount("");
      return;
    }
    // Fill in the list price (it can still be changed, e.g. for a discount).
    const pr = next?.price;
    if (pr != null) setAmount(pr > 0 ? String(pr / 100) : "");
  }
  /** Scan waiver (v1.4.0): fill what the waiver shows clearly; leave unclear fields blank and mark them to confirm. */
  function applyFill(f: WaiverFill) {
    const LABEL: Record<string, string> = { client: "Client name", service: "Service", amount: "Amount paid", lead: "Done by", assist: "Assisted by", addons: "Add-ons", date: "Date" };
    const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    const filled: string[] = [], info: string[] = [], warnings: string[] = [];
    let ask = f.confirm.filter((k) => ["client", "service", "amount", "lead", "assist", "addons"].includes(k) || (k === "date" && photosOptional));
    const snap: Record<string, string> = { ...askNow };
    // Client: from a booking, the booking already names the client; a clearly different waiver name becomes the waiver name.
    let name = client;
    if (booking) {
      ask = ask.filter((k) => k !== "client");
      if (f.client && nameKey(f.client) !== nameKey(booking.fbName) && nameKey(f.client) !== nameKey(booking.waiverName ?? "")) {
        setSameName(false); setClient(f.client); name = f.client; filled.push("Waiver name");
      }
    } else {
      name = f.client ?? ""; setClient(name); snap.client = name;
      if (f.client) filled.push(LABEL.client);
      const m = matchBooking(waiting, f);
      setScanBooking(m);
      if (m) info.push(`This client has an arrived booking (${m.fbName}${m.waiverName ? `, waiver name ${m.waiverName}` : ""}). Saving links the sale to it, so it isn't recorded twice.`);
    }
    if (f.serviceId && services.some((x) => x.id === f.serviceId)) { chooseService(f.serviceId, name); filled.push(LABEL.service); }
    else if (ask.includes("service")) { setService(""); snap.service = ""; }
    if (f.amount !== null && !ask.includes("amount")) { setAmount(String(f.amount)); filled.push(LABEL.amount); }
    else if (ask.includes("amount")) { setAmount(""); snap.amount = ""; }
    const lead = f.leadId ? employees.find((e) => e.id === f.leadId) : undefined;
    if (lead) { setWho(lead.id); filled.push(LABEL.lead); }
    else if (ask.includes("lead")) { setWho(""); snap.lead = ""; }
    // Only a commission-based lead has an "Assisted by".
    if (lead?.eligible === false) ask = ask.filter((k) => k !== "assist");
    else if (f.assistId !== null && !ask.includes("assist") && (f.assistId === "" || employees.some((e) => e.id === f.assistId))) {
      setPartner(f.assistId); filled.push(f.assistId ? LABEL.assist : "Assisted by (none)");
    } else if (ask.includes("assist")) { setPartner(""); snap.assist = ""; }
    if (f.addons.length || ask.includes("addons")) {
      const rows = f.addons.filter((a) => addons.some((o) => o.id === a.id)).map((a) => ({ service: a.id, amount: String(a.amount) }));
      setExtras(rows); snap.addons = JSON.stringify(rows);
      if (rows.length) filled.push(LABEL.addons);
    }
    // Other services of the visit (update-0093 rows), the package session, and what the papers say about payment.
    const moreRows = f.more.filter((m) => services.some((o) => o.id === m.id)).map((m) => ({ service: m.id, amount: String(m.amount), note: "" }));
    if (moreRows.length) { setMore(moreRows); filled.push("More services"); }
    const sv = f.serviceId ? services.find((x) => x.id === f.serviceId) : undefined;
    if (f.sessionNo && sv?.sessions?.length && f.sessionNo <= sv.sessions.length) { setSession(String(f.sessionNo)); filled.push("Session No."); }
    if (f.packagePaid) info.push("The waiver says this package was already paid. If so, choose \"Fully paid package\" above.");
    if (f.payments) info.push(`Paid by: ${f.payments}${f.dpBefore ? ` (after a ₱${f.dpBefore.toLocaleString("en-PH")} down payment paid before)` : ""}.`);
    else if (f.dpBefore) info.push(`The waiver subtracts a ₱${f.dpBefore.toLocaleString("en-PH")} down payment paid before.`);
    for (const c of f.checks) warnings.push(c);
    if (f.date && photosOptional && !ask.includes("date")) { setDay(f.date); filled.push(LABEL.date); }
    else if (f.date && f.date !== day) warnings.push(`The waiver is dated ${fmt(f.date)}, but this entry is for ${fmt(day)}.`);
    if (f.branch && branchName) {
      const a = nameKey(f.branch), b = nameKey(branchName.replace(/ \(.*\)$/, ""));
      if (!(b.startsWith(a) || a.startsWith(b))) warnings.push(`The waiver ticks ${f.branch}, but you're logging for ${branchName.replace(/ \(.*\)$/, "")}.`);
    }
    if (f.unsigned.length) warnings.push(`No client signature found on page ${f.unsigned.join(" and ")}. Have the client sign before saving.`);
    if (f.note) warnings.push(f.note);
    askSnap.current = snap;
    setAsks(ask);
    setScanWritten(f.written);
    setScanSum({ filled, confirm: ask.map((k) => LABEL[k] ?? k), info, warnings });
  }
  /** The gold "Please confirm" line under a field the waiver didn't show clearly. okLabel: confirm it as it is. */
  const askTag = (k: string, okLabel?: string) => asks.includes(k) ? (
    <span className="ask-tag"><IconWarning />Please confirm{scanWritten[k] ? <> · the waiver seems to say <q>{scanWritten[k]}</q></> : null}
      {okLabel && <button type="button" className="link-button small" onClick={() => setAsks(asks.filter((x) => x !== k))}>{okLabel}</button>}</span>
  ) : null;
  const asked = (k: string) => (asks.includes(k) ? " needs-confirm" : "");
  // Lead with "Assisted by: None" is saved as Solo; the 60/40 split applies only once an assistant is chosen (CHRIS Nov 26).
  // v1.17.1 (CHRIS Dec 11): someone not on commission can still be assisted. With an assistant it is saved as Lead +
  // assist: the lead (not on commission) gets nothing and a commissioned assistant still gets the 40% assist share.
  // Alone, it stays "no commission" (₱0) with Assisted by left empty.
  const effType: CommissionType = partner ? "LEAD" : person?.eligible === false ? "NONCOMMI" : "SOLO";
  // CHRIS Dec 4 (update-0119): a down payment entry itself earns no commission (the client is only reserved).
  const svcDp = isDpService(svc?.name);
  // update-0123 (CHRIS Dec 7): the client's unused down payment(s) come off this bill, whatever service they have now.
  // The amount typed is the total bill (commission on all of it); what is saved and declared today is the bill minus the DP.
  const serviceDay = photosOptional || backjob ? day : date;
  const dpList = kind === "PAID" && !svcDp && !pm ? dpFor(downPayments, client, serviceDay) : [];
  const dpUse = useDp && dpList.length > 0;
  const dpSum = dpList.reduce((s, d) => s + Number(d.cents), 0);
  const payToday = cents - dpSum;
  const dpBlocked = dpUse && cents > 0 && payToday <= 0;
  const dpChoices = services.filter((s) => !isDpService(s.name) && !promoIds.has(s.id));
  // CHRIS Nov 27 (update-0085): a balance paid after a DP earns 5% of the whole package (list) price.
  const dpPossible = paid && !dpUse && !svc?.sessions?.length && !!svc?.price && svc.price > 0 && cents > 0 && cents < svc.price;
  const dpOn = afterDp && dpPossible;
  const raw = dpOn ? previewCommission(svc!.price!, effType, null, null)
    : previewCommission(paid ? cents : 0, paid ? effType : "NONCOMMI", svc?.commission, svc?.price, svcDp);
  // Only commission-based people get a share; someone not on commission is never mentioned (CHRIS Nov 26).
  const leadEmp = person, assistEmp = partnerEmp;
  const shown = {
    lead: leadEmp?.eligible === false ? 0 : raw.lead,
    assist: assistEmp?.eligible === false ? 0 : raw.assist,
    solo: person?.eligible === false ? 0 : raw.solo,
  };
  // Add-ons pay 5% of what was paid for each, split like the main service (CHRIS Nov 26).
  const toCents = (t: string) => Math.round(Number(t.replace(/[,₱\s]/g, "")) * 100) || 0;
  const extraRows = paid ? extras.filter((x) => x.service) : [];
  const extra = extraRows.reduce((acc, x) => {
    const c = previewCommission(toCents(x.amount), effType, null, null);
    return { lead: acc.lead + (leadEmp?.eligible === false ? 0 : c.lead), assist: acc.assist + (assistEmp?.eligible === false ? 0 : c.assist), solo: acc.solo + (person?.eligible === false ? 0 : c.solo) };
  }, { lead: 0, assist: 0, solo: 0 });
  // update-0093: more services of the same visit, each with its own set commission or 5% (a discount earns 5% of what was paid).
  const moreChoices = services.filter((s) => (s.price ?? 0) > 0 && !s.sessions?.length);
  const moreRows = paid ? more.filter((x) => x.service) : [];
  for (const x of moreRows) {
    const s = moreChoices.find((o) => o.id === x.service);
    const c = previewCommission(toCents(x.amount), effType, s?.commission ?? null, s?.price ?? null, isDpService(s?.name));
    extra.lead += leadEmp?.eligible === false ? 0 : c.lead; extra.assist += assistEmp?.eligible === false ? 0 : c.assist; extra.solo += person?.eligible === false ? 0 : c.solo;
  }
  // update-0095: a double dose adds the next session's set commission (split like the main one).
  const canDouble = paid && !pm && !!svc?.sessions?.length && Number(session) < svc.sessions.length && svc.commission != null;
  if (canDouble && double) {
    const c = previewCommission(0, effType, svc!.commission, svc!.price);
    extra.lead += leadEmp?.eligible === false ? 0 : c.lead; extra.assist += assistEmp?.eligible === false ? 0 : c.assist; extra.solo += person?.eligible === false ? 0 : c.solo;
  }
  const moreJson = JSON.stringify(moreRows.map((x) => ({ service: x.service, amount: x.amount.trim(), note: x.note.trim() })));
  const mainTotal = shown.lead + shown.assist + shown.solo;
  const extraTotal = extra.lead + extra.assist + extra.solo;
  const p = { ...raw, lead: raw.lead + extra.lead, assist: raw.assist + extra.assist, total: mainTotal + extraTotal };
  shown.lead += extra.lead; shown.assist += extra.assist; shown.solo += extra.solo;
  const addonsJson = JSON.stringify(extraRows.map((x) => ({ service: x.service, amount: x.amount.trim() })));
  // CHRIS Nov 27: bundle sessions have no preset amount; anything else starts from the list price.
  const scheduled: number | null = null;
  const pkg = svc?.sessions?.length && !pm ? packageRecord(packages, client, svc.id) : null;
  const pkgRepeat = pkg && pkg.done.includes(Number(session)) ? pkg.lines.find((l) => l.session === Number(session)) : null;
  const listPrice = scheduled ?? svc?.price ?? null;
  const priceDiffers = paid && listPrice != null && (scheduled != null ? amount.trim() !== "" && cents !== scheduled : listPrice > 0 && cents > 0 && cents !== listPrice);
  const needsPhotos = kind === "PAID" || kind === "BACKJOB";
  // CHRIS Nov 28 (update-0104): a fully paid package needs ONE photo only: the client's session card.
  const missingPhotos = fullyPaid ? (photos.cards < 1 ? "Add a photo of the client's session card." : null)
    : !needsPhotos ? null
    : hasBa && (photos.count("BEFORE") < 1 || photos.count("AFTER") < 1) ? "Add at least one before and one after photo."
    : photos.count("WAIVER") < 2 ? "Add both pages of the signed waiver." : null;
  // update-0054: owners and the GM may save without photos; the lead and assist are then asked to add them.
  const missing = photosOptional ? null : missingPhotos;
  const needsPartner = paid && !!person;
  // update-0097 (CHRIS Nov 27): staff rotate, so for today the lists follow where people timed in. Timed in here first;
  // not timed in yet next; timed in at another branch only for owners and the GM (staff can't pick them).
  const isToday = day === (today ?? date);
  const groups = (skip?: string) => {
    const list = employees.filter((e) => e.id !== skip);
    if (!isToday) return { top: list.filter((e) => e.here), mid: list.filter((e) => !e.here), midLabel: "Other branches", away: [] as Opt[] };
    const timed = (e: Opt) => (e.at?.length ?? 0) > 0;
    return {
      top: list.filter((e) => e.atHere),
      mid: list.filter((e) => !timed(e)).sort((a, b) => Number(!!b.here) - Number(!!a.here)),
      midLabel: "Not timed in yet",
      away: list.filter((e) => timed(e) && !e.atHere), // update-0121 (CHRIS Dec 7): anyone may pick them
    };
  };
  const opts = (skip?: string) => {
    const g = groups(skip);
    return (
      <>
        {g.top.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        {g.mid.length > 0 && <optgroup label={g.midLabel}>{g.mid.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</optgroup>}
        {g.away.length > 0 && <optgroup label="Timed in at another branch">{g.away.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</optgroup>}
      </>
    );
  };
  const people = (
    <>
      <option value="">Choose…</option>
      {opts()}
    </>
  );
  return (
    <form ref={form} action={action} className="entry-form">
      <Msg s={state} />
      {state?.link && <p className="small"><a className="button secondary small" href={state.link}>Open the client&apos;s schedule to send them</a></p>}
      <input type="hidden" name="branch" value={branch} />
      {/* v0.106.2 (CHRIS Nov 28): anyone may log a backjob for an earlier day (owners and the GM: any entry). */}
      {!photosOptional && !backjob && <input type="hidden" name="date" value={date} />}
      <input type="hidden" name="type" value={effType} />
      <input type="hidden" name="kind" value={fullyPaid ? "PAID" : kind} />
      <input type="hidden" name="folder" value={photos.folder} />
      <input type="hidden" name="photos" value={fullyPaid ? photos.jsonOf((s) => !!s.card || s.kind === "WAIVER") : photos.jsonOf((s) => !s.card)} />
      <input type="hidden" name="proofs" value={fullyPaid ? "[]" : proofs.json} />
      <input type="hidden" name="addons" value={addonsJson} />
      <input type="hidden" name="more" value={moreJson} />
      {needsPhotos && !hasBa && <input type="hidden" name="no_ba" value="1" />}
      {!booking && scanBooking && <input type="hidden" name="booking" value={scanBooking.id} />}
      <WaiverAutofill key={scanKey} result={scanSum} onFill={applyFill} onPage={(f) => { void photos.add("WAIVER", [f]); }}
        services={services.map((x) => ({ id: x.id, name: promoItemLabel(x.id, promos) ?? x.name }))}
        staff={employees.map((e) => ({ id: e.id, name: e.name }))} addons={addons.map((a) => ({ id: a.id, name: a.name }))} />
      <div className="field">
        <span className="field-label">Did the client pay?</span>
        <div className="segmented choice branch-choice" role="radiogroup" aria-label="Did the client pay?">
          {KINDS.map((k) => (
            <button type="button" key={k.v} role="radio" aria-checked={kind === k.v} className={kind === k.v ? "on" : ""} onClick={() => {
              setKind(k.v);
              // Fully paid package: nothing paid today; a service that isn't a package is cleared so a package is picked.
              if (k.v === "PACKAGE") { setPaidTo(""); setExtras([]); setMore([]); setAfterDp(false); setMed(""); if (svc && !isPackage(svc)) setService(""); }
            }}>{k.label}</button>
          ))}
        </div>
        {fullyPaid && <span className="small muted">For a client who already paid for their whole package. Logged at ₱0 with no payment questions{noCommission ? "" : "; the session commission is still paid as usual"}.</span>}
        {backjob && <span className="small muted">Type what the client paid for the backjob, or 0 if it&apos;s free.{noCommission ? "" : " No commission."} A free backjob is saved as &ldquo;Service (retouch/backjob)&rdquo;.</span>}
        {!paid && !backjob && <span className="small muted">{noCommission ? "Logged at ₱0, so you can see every client handled." : "Logged at ₱0 with no commission, so you can see every client handled."}</span>}
      </div>
      {/* update-0088 (CHRIS Nov 27): what the backjob fixes and who did the first treatment, for backjob tracking. */}
      {kind === "BACKJOB" && (
        <div className="backjob-box">
          <div className="field">
            <span className="field-label">What needs fixing?</span>
            <div className="chip-pick" role="radiogroup" aria-label="What needs fixing?">
              {BACKJOB_REASONS.map((r) => (
                <button type="button" key={r.v} role="radio" aria-checked={bjReason === r.v} className={bjReason === r.v ? "on" : ""} onClick={() => setBjReason(bjReason === r.v ? "" : r.v)}>{r.label}</button>
              ))}
            </div>
          </div>
          <label>First treatment done by
            <select name="bj_staff" value={bjStaff} onChange={(e) => setBjStaff(e.target.value)}>
              <option value="">Find it from the client&apos;s last visit</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
            <span className="small muted">Leave it to find it automatically from the client&apos;s earlier entry of this service.</span>
          </label>
          <input type="hidden" name="bj_reason" value={bjReason} />
        </div>
      )}
      <div className="entry-grid">
        {(photosOptional || backjob) && (
          <label className="span2">Date of service{!photosOptional && <span className="muted"> (the day the backjob was done)</span>}
            <input type="date" name="date" required value={day} max={today ?? date} min={photosOptional ? undefined : backjobMin} onChange={(e) => setDay(e.target.value)} />
            {today && day !== today && <span className="small" style={{ color: "var(--bad)" }}>Logging for an earlier day ({new Date(`${day}T00:00:00Z`).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}).</span>}
          </label>
        )}
        {booking ? (
          <div className="span2 booking-name">
            <input type="hidden" name="booking" value={booking.id} />
            <label className="check-row">
              <input type="checkbox" checked={sameName} onChange={(e) => { setSameName(e.target.checked); setClient(e.target.checked ? booking.fbName : booking.waiverName ?? ""); }} />
              <span>Same Facebook and waiver name? <span className="muted">(booked as {booking.fbName})</span></span>
            </label>
            {sameName ? (
              <label>Client name<input name="client" readOnly value={booking.fbName} /></label>
            ) : (
              <label className={asked("client").trim()}><span>Waiver name <span className="muted">(used in all records; the booking keeps {booking.fbName} as the Facebook name)</span></span>
                <input name="client" required minLength={2} maxLength={120} autoComplete="off" placeholder="Full name, as on the waiver" value={client} onChange={(e) => setClient(e.target.value)} autoFocus={!client} />
              </label>
            )}
          </div>
        ) : (
          <label className={`span2${asked("client")}`}>Client name
            <input name="client" required minLength={2} maxLength={120} autoComplete="off" placeholder="Full name, as on the waiver" value={client} onChange={(e) => setClient(e.target.value)} />
            {askTag("client")}
          </label>
        )}
        {/* CHRIS Nov 26: Session No. – Service – Amount paid on one row. Most services are session 1; packages (e.g. Gluta) go up to 15. */}
        <div className={`span2 service-row ${paid ? "" : "unpaid"} ${svc?.sessions?.length ? "bundle" : ""}`}>
        {pm ? (
          <label className="session-field">Session No.
            <input type="hidden" name="session" value={pm.part && svc?.sessions?.length ? session : "1"} />
            <span className="promo-session">{pm.pay ? "Payment" : promoClient === "new" || pc ? `${pmUsed + 1} of ${pm.part!.sessions}` : "–"}</span>
          </label>
        ) : (
        <label className="session-field">Session No.
          <select name="session" value={session} onChange={(e) => setSession(e.target.value)} aria-label="Session number">
            {svc?.sessions?.length
              ? svc.sessions.map((_, i) => <option key={i + 1} value={i + 1}>{sessionLabel(i, svc.sessions!, svc.name)}</option>)
              : Array.from({ length: 15 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
          </select>
        </label>
        )}
        <label>Service
          <select name="service" required value={service} onChange={(e) => {
            setService(e.target.value);
            const next = services.find((x) => x.id === e.target.value);
            // A promo item: the client's promo decides the session and amount (update-0087).
            setPromoClient("");
            const nm = next ? promoOf(next.id, promos) : null;
            if (nm) {
              const list = (promos?.clients ?? []).filter((c) => c.promo_id === nm.promo.id);
              if (list.length === 0 && nm.promo.state === "APPROVED") pickPromoClient("new", next);
              else { setAmount(nm.pay ? "" : nm.part && next?.sessions?.length ? "" : "0"); }
              return;
            }
            // A bundle: the client's next session if they already have a package record, else session 1.
            // CHRIS Nov 27: the amount is left empty: staff type what this client paid (it varies by promo).
            if (next?.sessions?.length) {
              const rec = packageRecord(packages, client, next.id);
              setSession(String(rec ? Math.min(next.sessions.length, rec.last + 1) : Number(session) <= next.sessions.length ? Number(session) : 1));
              setAmount("");
              return;
            }
            // update-0123: a down payment has no set amount; staff type what the client paid.
            if (isDpService(next?.name)) { setAmount(""); return; }
            // Fill in the list price (it can still be changed, e.g. for a discount).
            const pr = next?.price;
            if (pr != null) setAmount(pr > 0 ? String(pr / 100) : "");
          }}>
        <label className={asked("service").trim() || undefined}>Service
          <select name="service" required value={service} onChange={(e) => chooseService(e.target.value)}>
            <option value="" disabled>Choose a service…</option>
            {svcList.filter((s) => !promoIds.has(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            {/* v1.18.0: one group per promo (the Glow Up Year plans add many items), payment line first. */}
            {(promos?.promos ?? []).map((pr) => {
              const ids = [pr.pay_service_id, ...pr.parts.map((x) => x.service_id)].filter((x): x is string => !!x);
              const items = ids.map((id) => svcList.find((s) => s.id === id)).filter((s): s is Opt => !!s);
              if (!items.length) return null;
              return (
                <optgroup key={pr.id} label={pr.title}>
                  {items.map((s) => <option key={s.id} value={s.id}>{promoItemLabel(s.id, promos) ?? s.name}</option>)}
                </optgroup>
              );
            })}
          </select>
          {askTag("service")}
        </label>
        {fullyPaid ? (
          <label>Amount paid (₱)
            <input type="hidden" name="amount" value="0" />
            <span className="fully-paid-tag">₱0 · fully paid</span>
          </label>
        ) : backjob ? (
          <label>Amount paid (₱)
            <input name="amount" inputMode="decimal" placeholder="0 if free" required value={amount} onChange={(e) => setAmount(e.target.value)} />
            {svc && amountTyped && cents === 0 && <span className="small backjob-name">Saved as <strong>{serviceLabel(svc.name, "BACKJOB", 0)}</strong></span>}
          </label>
        ) : paid && (
          <label>{dpUse ? "Total bill (₱)" : svcDp ? "Down payment (₱)" : "Amount paid (₱)"}
            <input name={dpUse ? "bill" : "amount"} inputMode="decimal" placeholder={svc?.sessions?.length && !pm ? "What the client paid (0 if none)" : dpUse ? "Full price of the service" : "e.g. 2500"} required value={amount} readOnly={!!pm?.part && !!pm.promo.pay_service_id} onChange={(e) => setAmount(e.target.value)} />
          <label className={asked("amount").trim() || undefined}>Amount paid (₱)
            <input name="amount" inputMode="decimal" placeholder={svc?.sessions?.length && !pm ? "What the client paid (0 if none)" : "e.g. 2500"} required value={amount} readOnly={!!pm?.part && !!pm.promo.pay_service_id} onChange={(e) => setAmount(e.target.value)} />
            {askTag("amount")}
          </label>
        )}
        </div>
        {/* update-0123 (CHRIS Dec 7): a down payment says which service it is for. */}
        {svcDp && paid && !fullyPaid && (
          <label className="span2 dp-for">Down payment for
            <select name="dp_for" required value={dpForSvc} onChange={(e) => setDpForSvc(e.target.value)}>
              <option value="" disabled>Choose the service…</option>
              {dpChoices.map((s) => <option key={s.id} value={s.id}>{s.name}{s.price ? ` ${centsToPhp(s.price)}` : ""}</option>)}
            </select>
            <span className="small muted">When {client.trim() || "the client"} comes back, this down payment comes off the bill, even if they switch to another service.</span>
          </label>
        )}
        {/* update-0123: the client's unused down payment, found by name, comes off this bill. */}
        {dpList.length > 0 && (
          <div className={`span2 dp-found${dpUse ? " on" : ""}`}>
            {dpUse && <input type="hidden" name="amount" value={payToday > 0 ? (payToday / 100).toFixed(2) : "0"} />}
            {dpUse && <input type="hidden" name="dp_ids" value={JSON.stringify(dpList.map((d) => d.id))} />}
            <label className="check-row">
              <input type="checkbox" checked={useDp} onChange={(e) => setUseDp(e.target.checked)} />
              <span>
                <strong>Use the down payment of {centsToPhp(dpSum)}</strong>
                {dpList.map((d) => (
                  <span key={d.id} className="dp-line small muted">{centsToPhp(Number(d.cents))} paid {dpDay(d.date)}{d.for_name ? ` for ${d.for_name}` : ""}{d.log_no ? ` · ${d.log_no}` : ""}{d.state === "PENDING" ? " · waiting for sign-off" : ""}</span>
                ))}
              </span>
            </label>
            {dpUse && (cents <= 0
              ? <span className="small muted">Type the total bill above. The down payment comes off it.</span>
              : dpBlocked
              ? <span className="small" style={{ color: "var(--bad)" }}>The down payment covers the whole bill. Untick it and ask the owner or GM how to log this.</span>
              : (
                <div className="dp-math">
                  <span>Total bill</span><span>{centsToPhp(cents)}</span>
                  <span>Down payment</span><span>− {centsToPhp(dpSum)}</span>
                  <strong>To pay today</strong><strong>{centsToPhp(payToday)}</strong>
                </div>
              ))}
            {dpUse && cents > 0 && !dpBlocked && <span className="small muted">Today&apos;s sales get {centsToPhp(payToday)}.{noCommission ? "" : " The commission is on the full bill."}</span>}
          </div>
        )}
        {/* update-0103 (CHRIS Nov 28): the account the money went TO. Not asked when nothing was paid now (₱0). */}
        {(paid || backjob) && !fullyPaid && (dpUse ? payToday > 0 : !/^\s*0*(\.0*)?\s*$/.test(amount || "x")) && (
          <fieldset className="span2 paid-to">
            <legend className="field-label">Payment sent to</legend>
            <p className="paid-to-warn" role="note"><IconWarning className="ic-lead" /><strong>{PAID_TO_WARNING}</strong> <span>Example: the client paid with their GCash app into our BPI account → choose BPI.</span></p>
            <div className="chip-pick paid-to-pick">
              {PAID_TO.map((o) => (
                <label key={o.v} className={paidTo === o.v ? "on" : ""}>
                  <input type="radio" name="paid_to" value={o.v} required checked={paidTo === o.v} onChange={() => setPaidTo(o.v)} />
                  {o.label}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {kind === "NO_CHARGE" && svc?.sessions?.length ? (
          <div className="span2 notice error small">A package session already paid for (or a free one) earns its session commission. Choose <strong>Fully paid package</strong> above (or Paid and type 0).</div>
        ) : null}
        {canDouble && (
          <label className="span2 double-dose">
            <input type="checkbox" name="double" value="1" checked={double} onChange={(e) => setDouble(e.target.checked)} />
            <span><strong>Double dose</strong> · uses 2 sessions of the package: session {session} and session {Number(session) + 1}, each with its commission</span>
          </label>
        )}
        {svc?.sessions?.length && !pm ? (
          <div className="span2 pkg-record small">
            {pkg ? (
              <>
                <strong>{client.trim()}&apos;s {svc.name}:</strong> started in Hermosapp at session {pkg.start} ({new Date(`${pkg.startDate}T00:00:00+08:00`).toLocaleDateString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric" })}).
                Sessions logged: {pkg.done.join(", ")} · paid so far {centsToPhp(pkg.paid)}.
                {pkg.last < svc.sessions.length ? <> Next: <strong>session {pkg.last + 1}</strong> of {svc.sessions.length}.</> : <> All {svc.sessions.length} sessions are logged.</>}
                {pkgRepeat && <span style={{ color: "var(--bad)", display: "block" }}>Session {session} is already logged for this client ({new Date(`${pkgRepeat.date}T00:00:00+08:00`).toLocaleDateString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric" })}). Check the session number.</span>}
              </>
            ) : client.trim().length >= 2
              ? <>No sessions of {svc.name} logged yet for {client.trim()}. The session you pick now starts their record (e.g. pick 2 if they did session 1 before Hermosapp).</>
              : <>Type the client&apos;s name to see their sessions of this package.</>}
          </div>
        ) : null}
        {pm && (
          <div className="span2 promo-pick">
            <input type="hidden" name="promo_client" value={promoClient} />
            <input type="hidden" name="promo_contact" value={contact} />
            <input type="hidden" name="promo_payments" value={pmInstall && promoClient === "new" ? payPlan : "1"} />
            <label>Client&apos;s promo ({pm.promo.title})
              <select value={promoClient} required onChange={(e) => pickPromoClient(e.target.value)}>
                <option value="" disabled>Choose the client…</option>
                {pm.promo.state === "APPROVED" && <option value="new">New client: starts {pm.promo.title} today</option>}
                {pmClients.map((c) => {
                  const done = pm.part ? c.used[pm.part.service_id] ?? 0 : null;
                  return <option key={c.id} value={c.id}>{c.client}{done !== null ? ` · ${done} of ${pm.part!.sessions} done` : ` · ${centsToPhp(Math.max(0, c.price_cents - c.paid_cents))} left to pay`} · until {c.ends_on}</option>;
                })}
              </select>
            </label>
            {!paid && <span className="small" style={{ color: "var(--bad)" }}>Promo sessions are logged as Paid (₱0 when the client already paid). For a backjob or check-up, pick the usual service instead.</span>}
            {promoClient === "new" && (
              <>
                <label>Client&apos;s mobile number <span className="muted">(optional, for reminders)</span>
                  <input inputMode="tel" maxLength={40} value={contact} onChange={(e) => setContact(e.target.value)} placeholder="09xx xxx xxxx" />
                </label>
                {pmInstall && (
                  <label>How will they pay?
                    <select value={payPlan} onChange={(e) => { setPayPlan(e.target.value); if (pm.pay) { const n = Number(e.target.value); setAmount(String((n > 1 ? planDues(pm.promo.price_cents, n, "2000-01-01")[0].amount : pm.promo.price_cents) / 100)); } }}>
                      <option value="1">Full payment today: {centsToPhp(pm.promo.price_cents)}</option>
                      {Array.from({ length: (pm.promo.max_payments ?? 1) - 1 }, (_, i) => i + 2).map((n) => {
                        const d = planDues(pm.promo.price_cents, n, "2000-01-01");
                        return <option key={n} value={n}>{n} monthly payments: {centsToPhp(d[0].amount)} today, then {centsToPhp(d[1].amount)} a month</option>;
                      })}
                    </select>
                  </label>
                )}
                {pmGated && !pm.pay && <span className="small" style={{ color: "var(--bad)" }}>Log their payment first: pick &quot;{pm.promo.title}: payment&quot; and choose New client there. Sessions open as they pay.</span>}
                {glowKey && pm.pay && (
                  <span className="small">
                    <strong>Glow Up Year: paid in full only.</strong> Before taking payment, go through the safety checklist with the client:{" "}
                    <a href={`/promos/papers?${new URLSearchParams({ plan: glowKey, doc: "checklist", ...(client.trim() ? { name: client.trim() } : {}) }).toString()}`} target="_blank" rel="noreferrer">print it for {client.trim() || "this client"}</a>.
                    {" "}After saving, their schedule, clinic copy and session card are ready to print.
                  </span>
                )}
                <span className="small muted">
                  Starts {pm.promo.title} for {client.trim() || "this client"} today: {pm.promo.parts.map((x) => `${x.sessions} ${x.name.replace(/\s*single session$/i, "")}`).join(", ")}, {centsToPhp(pm.promo.price_cents)}, valid {pm.promo.months} month{pm.promo.months === 1 ? "" : "s"}.
                  {" "}After saving you get their recommended schedule to send them.
                  {pm.promo.pay_service_id && !pm.pay ? " Log what they pay today on the payment line too." : ""}
                </span>
              </>
            )}
            {pc && pm.part && <span className="small muted">{pmDone ? <span style={{ color: "var(--bad)" }}>All {pm.part.sessions} sessions are used.</span> : `Session ${pmUsed + 1} of ${pm.part.sessions} for ${pc.client}.`}{pm.promo.pay_service_id ? " Already paid in the promo, so ₱0." : ""} {centsToPhp(Math.max(0, pc.price_cents - pc.paid_cents))} left to pay. <a href={`/promos/client/${pc.id}`}>Schedule</a></span>}
            {pc && pm.pay && <span className="small muted">{centsToPhp(pmBalance)} left to pay of {centsToPhp(pc.price_cents)}. <a href={`/promos/client/${pc.id}`}>Schedule</a></span>}
            {pc && pmPay && (pmPay.next ? <span className="small" style={{ color: pmPay.late ? "var(--bad)" : undefined }}>{pc.payments} monthly payments: next {centsToPhp(pmPay.next.amount)} due {pmPay.next.due}{pmPay.late ? ` (behind by ${centsToPhp(pmPay.behind)})` : ""}.</span> : <span className="small muted">Fully paid.</span>)}
            {pc && pm.part && pmGated && pmUsedAll >= pmUnlocked && pmUnlocked < (pm.promo.sessions ?? 0) && <span className="small" style={{ color: "var(--bad)" }}>Sessions follow payments: {pc.client} has used the {pmUnlocked} session{pmUnlocked === 1 ? "" : "s"} paid so far. Log their next payment first.</span>}
          </div>
        )}
        {meds.length > 0 && !fullyPaid && (
          <label className="span2"><span>Meds{!noCommission && <span className="muted"> (no commission)</span>}</span>
            <select name="meds" value={med} onChange={(e) => setMed(e.target.value)}>
              {medsChoices(meds).map((m) => <option key={m.v} value={m.v}>{m.label}</option>)}
            </select>
          </label>
        )}
        {paid && !fullyPaid && addons.length > 0 && (
          <div className={`span2 addons${asked("addons")}`}>
            {askTag("addons", "No other add-ons")}
            {extras.map((x, i) => (
              <div className="addon-row" key={i}>
                <label><span>Add-on{!noCommission && <span className="muted"> (5% commission)</span>}</span>
                  <select value={x.service} aria-label="Add-on" onChange={(e) => {
                    const a = addons.find((o) => o.id === e.target.value);
                    setExtras(extras.map((y, j) => j === i ? { service: e.target.value, amount: a?.price ? String(a.price / 100) : "" } : y));
                  }}>
                    <option value="" disabled>Choose an add-on…</option>
                    {addons.map((o) => <option key={o.id} value={o.id}>{o.name}{o.price ? ` ${centsToPhp(o.price)}` : ""}</option>)}
                  </select>
                </label>
                <label>Add-on paid (₱)
                  <input inputMode="decimal" placeholder="e.g. 500" value={x.amount} required={!!x.service} onChange={(e) => setExtras(extras.map((y, j) => j === i ? { ...y, amount: e.target.value } : y))} />
                </label>
                <button type="button" className="secondary small addon-remove" aria-label="Remove add-on" onClick={() => setExtras(extras.filter((_, j) => j !== i))}><IconX /></button>
              </div>
            ))}
            <button type="button" className="secondary small" onClick={() => setExtras([...extras, { service: addons.length === 1 ? addons[0].id : "", amount: addons.length === 1 && addons[0].price ? String(addons[0].price / 100) : "" }])}><IconPlus />Add-on{extras.length ? " (another)" : ""}</button>
          </div>
        )}
        {paid && !fullyPaid && (
          <div className="span2 addons more-services">
            {more.map((x, i) => {
              const s = moreChoices.find((o) => o.id === x.service);
              const differs = !!s && x.amount.trim() !== "" && toCents(x.amount) !== (s.price ?? 0);
              const set = (p: Partial<MoreRow>) => setMore(more.map((y, j) => (j === i ? { ...y, ...p } : y)));
              return (
                <div className="addon-row" key={i}>
                  <label><span>Another service</span>
                    <select value={x.service} aria-label="Another service" onChange={(e) => {
                      const o = moreChoices.find((m) => m.id === e.target.value);
                      set({ service: e.target.value, amount: o?.price ? String(o.price / 100) : "", note: "" });
                    }}>
                      <option value="" disabled>Choose a service…</option>
                      {moreChoices.map((o) => <option key={o.id} value={o.id}>{o.name} {centsToPhp(o.price ?? 0)}</option>)}
                    </select>
                  </label>
                  <label>Amount paid (₱)
                    <input inputMode="decimal" placeholder="e.g. 1500" value={x.amount} required={!!x.service} onChange={(e) => set({ amount: e.target.value })} />
                  </label>
                  <button type="button" className="secondary small addon-remove" aria-label="Remove service" onClick={() => setMore(more.filter((_, j) => j !== i))}><IconX /></button>
                  {differs && (
                    <label className="addon-note"><span>Reason for the different price <span className="muted">(list price {centsToPhp(s!.price ?? 0)})</span></span>
                      <input required minLength={3} maxLength={300} placeholder="e.g. 10% promo, loyalty discount" value={x.note} onChange={(e) => set({ note: e.target.value })} />
                    </label>
                  )}
                </div>
              );
            })}
            <button type="button" className="secondary small" onClick={() => setMore([...more, { service: "", amount: "", note: "" }])}><IconPlus />Another service{more.length ? " (one more)" : ""}</button>
            {more.length === 0 && <span className="small muted">Same client, more than one service? Add each one here: one entry, same photos, each with its own commission.</span>}
          </div>
        )}
        {dpPossible && (
          <label className="check-row span2">
            <input type="checkbox" name="after_dp" value="1" checked={afterDp} onChange={(e) => {
              setAfterDp(e.target.checked);
              if (e.target.checked && !priceNote.trim()) setPriceNote("Balance after DP");
              if (!e.target.checked && priceNote === "Balance after DP") setPriceNote("");
            }} />
            <span>This is the balance after a DP (down payment) <span className="muted">(commission is 5% of the full price {centsToPhp(svc!.price!)})</span></span>
          </label>
        )}
        {priceDiffers && (
          <label className="span2"><span>Reason for the different price <span className="muted">({scheduled != null ? `session ${session} of this bundle is ${centsToPhp(scheduled)}` : `list price ${centsToPhp(listPrice!)}`})</span></span>
            <input name="price_note" required minLength={3} maxLength={300} placeholder="e.g. 10% promo, loyalty discount" value={priceNote} onChange={(e) => setPriceNote(e.target.value)} />
          </label>
        )}
      </div>
      {fullyPaid ? (
        <>
          {/* CHRIS Nov 28: "Upload session card (add waivers if available)": the card is required, waiver pages optional. */}
          <PhotoGroup api={photos} title="Upload session card (add waivers if available)" max={1}
            hint={photosOptional ? "One clear photo of the client's Hermosa session card (optional for owners and the GM)." : "Required: one clear photo of the client's Hermosa session card. No before and after photos needed."}
            kinds={[{ kind: "CARD", label: "Add session card photo" }]} />
          <PhotoGroup api={photos} scan={false} title="Waiver pages (optional)" hint="If the client signed a waiver this visit, add its pages too."
            kinds={[{ kind: "WAIVER", label: "Add waiver page" }]} />
        </>
      ) : (<>
      {needsPhotos && (
        <label className="check-row">
          <input type="checkbox" checked={hasBa} onChange={(e) => setHasBa(e.target.checked)} />
          <span>Service has before and after photo? <span className="muted">{hasBa ? "(Yes: add at least one before and one after)" : "(No: only the signed waiver is needed)"}</span></span>
        </label>
      )}
      <PhotoGroup api={photos} title="Before and after photos" hint={needsPhotos && hasBa ? "Pick them all at once (at least one before and one after). Tap a photo's label to switch Before / After." : "Optional for this visit. Tap a photo's label to switch Before / After."}
        kinds={[{ kind: "AUTO", label: "Add before & after photos" }]} />
      <label className="check-row">
        <input type="checkbox" name="share" value="1" checked={share} onChange={(e) => setShare(e.target.checked)} />
        <span>Did the client allow sharing of their photos? <span className="muted">(adds them to Social media)</span></span>
      </label>
      <PhotoGroup api={photos} scan={false} title="Waiver (2 pages)" hint={needsPhotos ? "A clear photo of each page of the signed waiver." : "Optional for this visit."}
        kinds={[{ kind: "WAIVER", label: "Add waiver page" }]} />
      </>)}
      {!fullyPaid && <ProofGroup api={proofs} />}
      <div className="entry-grid">
        <label className={needsPartner ? "" : "span2"}>{!paid ? "Handled by" : "Done by"}
          <select name="employee" required value={who} onChange={(e) => { setWho(e.target.value); if (e.target.value === partner) setPartner(""); }}>{people}</select>
        <label className={`${needsPartner ? "" : "span2"}${asked("lead")}`.trim() || undefined}>{!paid ? "Handled by" : "Done by"}
          <select name="employee" required value={who} onChange={(e) => { setWho(e.target.value); if (e.target.value === partner || employees.find((x) => x.id === e.target.value)?.eligible === false) setPartner(""); }}>{people}</select>
          {askTag("lead")}
        </label>
        {needsPartner && (
          <label className={asked("assist").trim() || undefined}><span>Assisted by <span className="muted">(optional)</span></span>
              <select name="partner" value={partner} onChange={(e) => setPartner(e.target.value)}>
                <option value="">None</option>
                {opts(who)}
              </select>
              {askTag("assist", "None is right")}
          </label>
        )}
        <label className="span2"><span>Note <span className="muted">(optional)</span></span>
          <input name="note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>
      <div className="entry-foot">
        <div className="preview">
          {noCommission ? null : p.total > 0 ? (
            <>
              <span>Commission {centsToPhp(p.total)}</span>
              {extraTotal > 0 && <span className="muted">{svc?.name ?? "service"} {centsToPhp(mainTotal)} + add-on{extraRows.length > 1 ? "s" : ""} {centsToPhp(extraTotal)}</span>}
              {effType === "SOLO" && <span className="muted">all to the performer (no assistant)</span>}
              {needsPartner && effType !== "SOLO" && shown.lead > 0 && shown.assist === 0 && <span className="muted">lead {centsToPhp(shown.lead)}</span>}
              {needsPartner && effType !== "SOLO" && shown.lead === 0 && shown.assist > 0 && <span className="muted">assist {centsToPhp(shown.assist)}{person?.eligible === false ? " (Done by is not on commission)" : ""}</span>}
              {needsPartner && effType !== "SOLO" && shown.lead > 0 && shown.assist > 0 && <span className="muted">lead {centsToPhp(p.lead)} · assist {centsToPhp(p.assist)}</span>}
            </>
          ) : (
            <span className="muted">{backjob ? (cents > 0 ? `Backjob ${centsToPhp(cents)}: no commission` : "Backjob: no commission") : !paid ? "Unpaid visit: no commission" : svcDp ? "Down payment: no commission. When the client comes back it comes off their bill, and the service earns its full commission." : person?.eligible === false ? "Commission ₱0: Done by is not on commission" : cents > 0 ? "" : "Enter the amount paid to see the commission"}</span>
          )}
        </div>
        <button type="submit" disabled={pending || photos.uploading || proofs.uploading || !!missing || dpBlocked} title={missing ?? undefined}>
        <button type="submit" disabled={pending || photos.uploading || proofs.uploading || !!missing || asks.length > 0} title={asks.length ? "Confirm the fields marked in gold first." : missing ?? undefined}>
          {pending ? "Saving…" : photos.uploading || proofs.uploading ? "Uploading photos…" : today && day !== today ? `Add to the ${new Date(`${day}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" })} log` : "Add to today's log"}
        </button>
      </div>
      {asks.length > 0 && <p className="small entry-missing ask-left">Confirm the {asks.length === 1 ? "field" : `${asks.length} fields`} marked in gold first (the waiver wasn&apos;t clear there).</p>}
      {missing && !photos.uploading && (!!service || !!client || photos.slots.length > 0) && <p className="small muted entry-missing">{missing}</p>}
      {state?.duplicate && (
        <div className="notice warn dup-check">
          <span><strong>Already logged?</strong> {state.duplicate}</span>
          <button type="submit" className="small" disabled={pending} onClick={(e) => {
            // A button's own name/value doesn't always reach a server action (see pick()), so write it into a hidden field.
            const f = e.currentTarget.form; if (!f) return;
            let i = f.querySelector<HTMLInputElement>('input[name="confirm"]');
            if (!i) { i = document.createElement("input"); i.type = "hidden"; i.name = "confirm"; f.appendChild(i); }
            i.value = "1";
          }}>Yes, separate visit. Log it</button>
        </div>
      )}
    </form>
  );
}

export function DecideButtons({ id }: { id: string }) {
  const [state, action, pending] = useActionState(decideLog, undefined);
  const [rejecting, setRejecting] = useState(false);
  if (state?.ok) return <span className={`pill ${state.ok === "Approved" ? "PUBLISHED" : "REVERSED"}`}>{state.ok}</span>;
  return (
    <form action={action} className="fill-row">
      <input type="hidden" name="log" value={id} />
      {rejecting ? (
        <>
          <input name="note" placeholder="Reason" required minLength={3} maxLength={300} autoFocus />
          <button type="submit" onClick={pick("reject")} className="danger small" disabled={pending}><IconX />Reject</button>
          <button type="button" className="secondary small" onClick={() => setRejecting(false)}>Cancel</button>
        </>
      ) : (
        <>
          <button type="submit" onClick={pick("approve")} className="small" disabled={pending}><IconCheck />Approve</button>
          <button type="button" className="secondary small" onClick={() => setRejecting(true)}><IconX />Reject</button>
        </>
      )}
      {state?.error && <span className="small" style={{ color: "var(--bad)" }}>{state.error}</span>}
    </form>
  );
}

/** Owners and the GM (update-0060): approve the ticked entries, or every waiting entry of the day, in one go. */
// v0.100.6 (CHRIS Nov 28): "Approve all" leaves out entries that look logged twice; check those one by one.
// UX-09 (Nov 30): say which days the count covers (the Sign-off card above counts only the chosen day).
export function BatchApprove({ ids, held = 0, scope }: { ids: string[]; held?: number; scope?: string }) {
  const [state, action, pending] = useActionState(approveMany, undefined);
  return (
    <form id="batch-approve" action={action} className="batch-approve">
      {ids.map((id) => <input key={id} type="hidden" name="all" value={id} />)}
      <span className="small muted">{ids.length + held} waiting{scope ? ` ${scope}` : ""}. Tick entries below, or approve them all.{held > 0 && <> <b className="warn-text">{held} look{held === 1 ? "s" : ""} logged twice</b> and {held === 1 ? "is" : "are"} left out of Approve all.</>}</span>
      <button type="submit" className="secondary small" disabled={pending} onClick={pick("selected")}><IconCheck />Approve ticked</button>
      {ids.length > 0 && <button type="submit" className="small" disabled={pending} onClick={(e) => { if (!confirm(`Approve all ${ids.length} waiting entries${held ? ` (not the ${held} that look logged twice)` : ""}?`)) { e.preventDefault(); return; } pick("all")(e); }}><IconCheck />Approve all {ids.length}</button>}
      {state?.ok && <span className="small" style={{ color: "var(--good)" }}>{state.ok}</span>}
      {state?.error && <span className="small" style={{ color: "var(--bad)" }}>{state.error}</span>}
    </form>
  );
}

export function AddServiceForm() {
  const [state, action, pending] = useActionState(addService, undefined);
  return (
    <form action={action} className="fill-row">
      <input name="name" placeholder="New service name" required minLength={2} maxLength={120} style={{ width: 220 }} />
      <button type="submit" className="secondary small" disabled={pending}>Add service</button>
      {state?.error && <span className="small" style={{ color: "var(--bad)" }}>{state.error}</span>}
      {state?.ok && <span className="small" style={{ color: "var(--good)" }}>{state.ok}</span>}
    </form>
  );
}

/** CHRIS Nov 26 (update-0073): owners and the GM fix an entry's date when it was logged on the wrong day. */
export function ChangeDateForm({ id, date, max }: { id: string; date: string; max: string }) {
  const [s, action, pending] = useActionState(changeDate, undefined);
  const [open, setOpen] = useState(false);
  if (s?.ok) return <div className="small ok-text">{s.ok}</div>;
  if (!open) return <button type="button" className="link-button small" onClick={() => setOpen(true)}>Change date</button>;
  return (
    <form action={action} className="change-date">
      <input type="hidden" name="id" value={id} />
      <input type="date" name="date" defaultValue={date} max={max} required aria-label="Correct date" />
      <button className="small" disabled={pending}>Save</button>
      <button type="button" className="secondary small" onClick={() => setOpen(false)}>Cancel</button>
      {s?.error && <span className="field-error">{s.error}</span>}
    </form>
  );
}

/** update-0095: a package session saved as "No charge" becomes Paid ₱0 with its session commission (owners / GM). */
export function FixPackageForm({ id }: { id: string }) {
  const [s, action, pending] = useActionState(fixPackageSession, undefined);
  if (s?.ok) return <div className="small ok-text">{s.ok}</div>;
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <button className="small" disabled={pending}>Make it Paid ₱0 + commission</button>
      {s?.error && <span className="field-error">{s.error}</span>}
    </form>
  );
}

/** update-0095: void a duplicate or wrong entry, even an approved one (owners / GM). */
// v0.100.6 (CHRIS Nov 28): "Remove entry" (was "Void entry"), also right on a card that looks logged twice, reason filled in.
// The entry stays on record as Rejected with the reason; it no longer counts in sales or commission.
export function VoidEntryForm({ id, reason = "", label = "Remove entry", cls = "link-button small" }: { id: string; reason?: string; label?: string; cls?: string }) {
  const [s, action, pending] = useActionState(voidEntry, undefined);
  const [open, setOpen] = useState(false);
  if (s?.ok) return <div className="small ok-text">{s.ok}</div>;
  if (!open) return <button type="button" className={cls} onClick={() => setOpen(true)}>{label}</button>;
  return (
    <form action={action} className="change-date">
      <input type="hidden" name="id" value={id} />
      <input name="reason" required minLength={3} maxLength={300} defaultValue={reason} placeholder="Why, e.g. logged twice, same as SL-271126-004" aria-label="Why remove this entry" autoFocus />
      <button className="small danger" disabled={pending}>{pending ? "Removing…" : "Remove"}</button>
      <button type="button" className="secondary small" onClick={() => setOpen(false)}>Cancel</button>
      {s?.error && <span className="field-error">{s.error}</span>}
    </form>
  );
}

/** update-0095 (Geraldine's list): fix a misspelled client name. Management may fix every entry with that name at once. */
export function RenameClientForm({ id, name, all }: { id: string; name: string; all: boolean }) {
  const [s, action, pending] = useActionState(renameClient, undefined);
  const [open, setOpen] = useState(false);
  if (s?.ok) return <div className="small ok-text">{s.ok}</div>;
  if (!open) return <button type="button" className="link-button small" onClick={() => setOpen(true)}>Fix name</button>;
  return (
    <form action={action} className="change-date">
      <input type="hidden" name="id" value={id} />
      <input name="name" defaultValue={name} required minLength={2} maxLength={120} aria-label="Correct client name" autoFocus />
      {all && <label className="small" style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" name="all" value="1" defaultChecked style={{ width: "auto" }} /> All entries named &ldquo;{name}&rdquo;</label>}
      <button className="small" disabled={pending}>Save</button>
      <button type="button" className="secondary small" onClick={() => setOpen(false)}>Cancel</button>
      {s?.error && <span className="field-error">{s.error}</span>}
    </form>
  );
}

/** update-0095: owners and the GM move an entry to the branch where it was really done. */
export function ChangeBranchForm({ id, branch, branches }: { id: string; branch: string; branches: { id: string; name: string }[] }) {
  const [s, action, pending] = useActionState(changeBranch, undefined);
  const [open, setOpen] = useState(false);
  if (s?.ok) return <div className="small ok-text">{s.ok}</div>;
  if (!open) return <button type="button" className="link-button small" onClick={() => setOpen(true)}>Change branch</button>;
  return (
    <form action={action} className="change-date">
      <input type="hidden" name="id" value={id} />
      <select name="branch" defaultValue={branch} aria-label="Correct branch">{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
      <button className="small" disabled={pending}>Save</button>
      <button type="button" className="secondary small" onClick={() => setOpen(false)}>Cancel</button>
      {s?.error && <span className="field-error">{s.error}</span>}
    </form>
  );
}

/** update-0103 (CHRIS Nov 28): set or change the account the visit's payment went to. */
export function PaidToForm({ id, value }: { id: string; value: string | null }) {
  const [s, action, pending] = useActionState(changePaidTo, undefined);
  const [open, setOpen] = useState(false);
  if (s?.ok) return <div className="small ok-text">{s.ok}</div>;
  if (!open) return <button type="button" className="link-button small" onClick={() => setOpen(true)}>{value ? "Change payment account" : "Set payment account"}</button>;
  return (
    <form action={action} className="change-date paid-to-fix">
      <input type="hidden" name="id" value={id} />
      <span className="paid-to-warn small" role="note"><IconWarning className="ic-lead" /><strong>{PAID_TO_WARNING}</strong></span>
      <select name="paid_to" defaultValue={value ?? ""} required aria-label="Payment sent to">
        <option value="" disabled>Payment sent to…</option>
        {PAID_TO.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
      </select>
      <button className="small" disabled={pending}>Save</button>
      <button type="button" className="secondary small" onClick={() => setOpen(false)}>Cancel</button>
      {s?.error && <span className="field-error">{s.error}</span>}
    </form>
  );
}

/** CHRIS Nov 27 (update-0085): owners and the GM mark an entry as the balance after a DP (commission = 5% of the full price). */
export function AfterDpForm({ id, on }: { id: string; on: boolean }) {
  const [s, action, pending] = useActionState(toggleAfterDp, undefined);
  return (
    <form action={action} className="inline-form" onSubmit={(e) => { if (on && !confirm("Unmark this entry? Its commission goes back to 5% of the amount paid.")) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="on" value={on ? "0" : "1"} />
      <button className="link-button small" disabled={pending}>{pending ? "Saving…" : on ? "Not a DP balance" : "Balance after DP"}</button>
      {s?.ok && <span className="small ok-text"> {s.ok}</span>}
      {s?.error && <span className="field-error"> {s.error}</span>}
    </form>
  );
}

/** update-0123: owners and the GM mark an old down payment as already used, so it stops coming off the client's next bill. */
export function SettleDpForm({ id }: { id: string }) {
  const [s, action, pending] = useActionState(settleDp, undefined);
  const [open, setOpen] = useState(false);
  if (s?.ok) return <span className="small ok-text">{s.ok}</span>;
  if (!open) return <button type="button" className="link-button small" onClick={() => setOpen(true)}>Down payment already used</button>;
  return (
    <form action={action} className="inline-form">
      <input type="hidden" name="id" value={id} />
      <input name="note" required minLength={3} maxLength={200} placeholder="Where it was used, e.g. paid on paper Nov 20" aria-label="Where the down payment was used" />
      <button className="small" disabled={pending}>{pending ? "Saving…" : "Mark used"}</button>
      {s?.error && <span className="field-error"> {s.error}</span>}
    </form>
  );
}

/** Owners only: once a month's sales are final, number its entries in order (date, then branch, then time entered). */
export function RenumberForm({ month, label }: { month: string; label: string }) {
  const [s, action, pending] = useActionState(renumberMonth, undefined);
  return (
    <form action={action} className="renumber" onSubmit={(e) => { if (!confirm(`Re-number every ${label} entry in order? Their numbers will change.`)) e.preventDefault(); }}>
      <input type="hidden" name="month" value={month} />
      <span className="small muted">Entry numbers (SL-) run in the order entries were made. Once {label} sales are final, put them in order of service date, then branch:</span>
      <button className="secondary small" disabled={pending}>{pending ? "Re-numbering…" : `Re-number ${label}`}</button>
      {s?.ok && <span className="small ok-text">{s.ok}</span>}
      {s?.error && <span className="field-error">{s.error}</span>}
    </form>
  );
}

/** update-0101 (CHRIS Nov 28): put a meds / add-on line under the client's main sale; the main sale's SL number stays. */
export function MergeForm({ main, line, label }: { main: string; line: string; label: string }) {
  const [s, action, pending] = useActionState(mergeEntry, undefined);
  if (s?.ok) return <span className="small ok-text">{s.ok}</span>;
  return (
    <form action={action} className="merge-form">
      <input type="hidden" name="main" value={main} />
      <input type="hidden" name="line" value={line} />
      <button className="small" disabled={pending}>{pending ? "Merging…" : label}</button>
      {s?.error && <span className="field-error">{s.error}</span>}
    </form>
  );
}

/** Undo a merge: the line gets its own SL number again. */
export function SeparateForm({ line }: { line: string }) {
  const [s, action, pending] = useActionState(separateEntry, undefined);
  if (s?.ok) return <span className="small ok-text">{s.ok}</span>;
  return (
    <form action={action} className="inline-form">
      <input type="hidden" name="line" value={line} />
      <button className="link-like small" disabled={pending}>{pending ? "…" : "Separate"}</button>
      {s?.error && <span className="field-error">{s.error}</span>}
    </form>
  );
}

/** v0.101.2 (CHRIS Nov 28: the Fix entry button jumped when opened): the button stays put at the right end of the
 *  action row (it turns into "Close fix tools"), and the tools open in their own panel under the whole row. */
export function FixEntry({ children, open: start = false }: { children: React.ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(start);
  return (
    <>
      <button type="button" className={`entry-fix-toggle${open ? " on" : ""}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? "Close fix tools" : "Fix entry"}
      </button>
      {open && <div className="entry-more-body" role="group" aria-label="Fix this entry">{children}</div>}
    </>
  );
}
