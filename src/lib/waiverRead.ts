// Service log › Scan waiver (v1.4.0, CHRIS Dec 5): what the reader is told about Hermosa's signed waiver, and how its answer
// becomes a fill plan for the Add a service form. CHRIS: "get the details which are readable and auto fill those; for the
// unclear ones, leave it blank and ask for confirmation." Pure functions (no SDK) so they can be tested; the call itself is
// in app/api/services/waiver-scan.

export type Choice = { id: string; name: string };

/** One read field: the value as the reader understood it, and whether it was clearly readable. */
export type Read<T> = { value: T | null; clear: boolean };

/** The reader's raw answer (the shape the JSON schema asks for). */
export type RawWaiver = {
  is_waiver: boolean;
  client_name: Read<string>;
  fb_username: Read<string>;
  date: Read<string>;
  branch: Read<string>;
  service_written: string | null;
  service_id: Read<string>;
  amount: Read<number>;
  grand_total: Read<number>;
  lead_written: string | null;
  lead_id: Read<string>;
  assist_written: string | null;
  /** "NONE" when the Assist line is clearly empty. */
  assist_id: Read<string>;
  addons: { written: string; addon_id: string | null; amount: number | null; clear: boolean }[];
  /** Other services of the same visit (e.g. a 2nd service written on the Facial line). */
  more_services?: { written: string; service_id: string | null; amount: number | null; clear: boolean }[];
  /** The session number of a package (e.g. "(2nd)" = 2), when written. */
  session_no?: Read<number>;
  /** True when the forms say the package was already paid and this visit's main service costs nothing. */
  package_already_paid?: boolean;
  /** Everything the client paid at this visit, after any earlier down payment. */
  paid_today?: Read<number>;
  /** A down payment paid on an earlier day and subtracted on the form. */
  dp_before?: number | null;
  /** How today's payment was made, e.g. [{method:"Cash",amount:3000},{method:"GCash",amount:5250}]. */
  payments?: { method: string; amount: number | null }[];
  /** Places where the papers disagree with each other (e.g. the slip's amount differs from page 2). */
  mismatches?: string[];
  signed_page1: boolean;
  signed_page2: boolean;
  note: string;
};

export const WAIVER_BRANCHES = ["QC Main", "Fairview", "Marikina", "Sta. Maria"] as const;

/** The instructions. Stable text first; the lists change rarely. */
export function waiverSystem(services: Choice[], staff: Choice[], addons: Choice[]) {
  const list = (l: Choice[]) => l.map((x) => `${x.id} = ${x.name}`).join("\n");
  return [
    "You read photos of a signed client waiver (\"Declaration and Consent Form\") from Hermosa Aesthetics, an aesthetic clinic in the Philippines,",
    "so the clinic's sales log entry can be filled in from it. The form is often filled in by hand, in English or Filipino.",
    "",
    "The photos can show up to 3 papers of one visit, one per photo or overlapping in one photo, sometimes with the client's session card on top:",
    "- Page 1 (Declaration and Consent Form): Full name, Date, Date of birth / Age, Address, Active mobile no., Procedure, medical questions, a consent",
    "  paragraph, and the client's signature. Newer prints also have Branch tick boxes and a Service log code.",
    "- Page 2: \"After the procedure\" statements, the client's signature, and a box \"To be filled by clinic staff\" / \"FOR CLINIC STAFF\". There are two layouts:",
    "  (a) OLD/CURRENT: Aesthetician/s Lead and Assist, Client's Facebook/IG Username, then a table: Package availed, Facial, Diamond tip, Mupirocin,",
    "      Clindamycin 300mg, Grand total. Staff write the amount AND the service name on the Package line (\"14,000 Ultramax Hiko\"), often use the Facial line",
    "      for a 2nd service or an add-on (\"6,000 Barbie arms trio (1st dose)\"), draw one bracket over Mupirocin and Clindamycin for the meds (= complete meds),",
    "      and write payment notes beside or under Grand total (\"9,000 - CASH\", \"NO DP\", \"- 500 DP GCASH 11/08\", \"12k cash / 2k gcash\", \"BT BPI\").",
    "      The branch is usually written after the FB/IG name: \"(main)\" or \"MAIN\" or \"QC\" = QC Main, \"(Fairview)\" or \"FV\" = Fairview, \"SMB\" or \"Sta. Maria\" or",
    "      \"Bulacan\" = Sta. Maria, \"MKN\" or \"Marikina\" = Marikina. Don't put that branch word in fb_username.",
    "  (b) FORM V2 (marked \"PAGE 2 · V2\", black squares in the corners): one grid of boxes: Branch (tick), Date (MM/DD/YY), Client name,",
    "      FB / IG name, Lead, Assist (or \"None\" ticked), SL code; up to 5 service rows each with Session no. \"__ of __\" and ₱ today; an add-ons row",
    "      (ticks for Meds, Facial, Diamond tip, Alartox, Other) with one ₱ today amount for all ticked add-ons; Total ₱, Less DP paid before ₱, Paid today ₱;",
    "      payment boxes Cash ₱, GCash ₱, Maya ₱, Card ₱, Bank transfer ₱, Bank / ref. no.; ticks for Package already paid (₱0 today), Backjob,",
    "      Session card stamped; then the client's payment confirmation signature (so there is no separate payment slip).",
    "      When several add-ons are ticked with one amount, give one addons row whose written text lists them and clear false.",
    "- Payment slip (\"Client Payment Confirmation\"; in form V2 this is part of page 2): Client name, Date, Service/s availed, Amount paid, Payment method",
    "  tick boxes (Cash, GCash, Maya, Credit card, Debit card, Bank transfer with the bank, Other), Attending staff, client signature.",
    "- Session card (small card with stamped circles): the package name and dates of earlier sessions. Use it only to understand the session number; never",
    "  read its old amounts as today's payment.",
    "",
    "How staff write: money as \"14,000\", \"14000\", \"14k\" or \"9.8k\" (= 9800); \"FREE\" or \"0\" = ₱0; \"claimed\" next to meds means the meds were given",
    "(their price only if a number is written); \"Paid\" or \"fully paid\" in the amount column means a session of a package already paid for (₱0 today).",
    "Philippine dates are month/day/year. Staff names are nicknames and spelling varies (e.g. Jaz/JAS/Jas, Jes/Jess for Jesel, VAN/Vane for Vanessa,",
    "\"Sara (solo)\" = Sara with no assist): match them to the STAFF list by sound and spelling when exactly one person fits.",
    "When page 1 has no date, use the payment slip's date. When the papers disagree, prefer page 2's staff box for staff and services, and the",
    "Grand total / down payment math on page 2 for money, then list the disagreement in mismatches.",
    "",
    "The most important rule: only fill a field when you can read it clearly. When handwriting is unclear, smudged, cut off, crossed out, or you would be",
    "guessing between two readings, set clear to false (you may still give your best reading as value). When a field is empty or missing, value null, clear true.",
    "Never invent anything. Never read a value from one field into another (the client's name is never the staff member's name).",
    "",
    "Fields:",
    "- client_name: the client's full name as written (Full name line, or the \"I, ____\" line, or the printed name by the signature). Use normal capitalisation (\"Maria Santos\").",
    "- fb_username: the client's Facebook or Instagram name or username as written.",
    "- date: the date the form was signed, YYYY-MM-DD. Philippine dates are written month/day/year. A date without a year is in the current year unless that would be after today.",
    "- branch: the branch, exactly one of: " + WAIVER_BRANCHES.join(", ") + ". From the ticked box, else the branch word after the FB/IG name. Null if neither.",
    "- service_written: the procedure or package exactly as written (Procedure line, the consent line, or Package availed).",
    "- service_id: the id of the matching service from the SERVICES list below. Match the meaning, not just letters: e.g. \"Hiko\" or \"nose thread\" means a Hiko service,",
    "  \"UV lift\" means Ultra V Lift, \"botox\" or \"jaw\" means Jawtox. If the writing could match more than one service in the list (e.g. it says \"Hiko\" but the list has",
    "  several Hiko packages and the form doesn't say which), give your best id with clear false.",
    "- amount: what the client paid TODAY for the main service or package (the amount on the Package line, minus an earlier down payment for it if the",
    "  form subtracts one), a number with no peso sign or commas. 0 when the package was already paid.",
    "- grand_total: the Grand total, if written.",
    "- more_services: any OTHER service of the same visit (not add-ons or meds), e.g. a 2nd service written on the Facial line, with service_id from SERVICES",
    "  (or null) and its amount today. Empty when there is only one service.",
    "- session_no: the session number of a package when written (\"(2nd)\" = 2, \"10th\" = 10, \"1st session\" = 1). Null when not written.",
    "- package_already_paid: true when the forms say this session's package was already paid (\"Paid\", \"fully paid\") and nothing is paid for it today.",
    "- paid_today: everything the client paid at this visit (all services and add-ons), after any earlier down payment.",
    "- dp_before: a down payment from an earlier day that the form subtracts, else null.",
    "- payments: how today's payment was made, one row per method with its amount if written (methods: Cash, GCash, Maya, Credit card, Debit card,",
    "  Bank transfer (add the bank, e.g. \"Bank transfer BPI\"), Other). Empty when not written.",
    "- mismatches: short plain-English notes where the papers disagree, e.g. \"Slip says ₱9,800 paid; page 2 works out to ₱9,300 after the ₱500 DP.\",",
    "  \"Slip ticks Cash only; page 2 says ₱12,000 cash + ₱2,000 GCash.\", \"Page 2 Grand total ₱9,000 doesn't include the ₱800 meds.\" Empty if they agree.",
    "- lead_written / lead_id: the Lead as written, and the matching id from the STAFF list (staff write a nickname; match it only if exactly one staff",
    "  member fits, otherwise clear false). The payment slip's Attending staff is usually the lead.",
    "- assist_written / assist_id: the Assist line the same way. If the Assist line is there and clearly empty or says none / N/A, assist_id value \"NONE\", clear true.",
    "- addons: one row per add-on line that has an amount or a tick (skip empty lines). addon_id = the matching id from the ADD-ONS list, or null if none fits.",
    "- signed_page1 / signed_page2: true when that page has the client's signature (page 2 counts as signed if any client signature line on it is signed).",
    "- is_waiver: false when the photos are not this kind of waiver at all.",
    "- note: one short sentence in plain English about anything staff should check (e.g. \"Amount is crossed out and rewritten.\"). Empty if nothing.",
    "",
    "SERVICES (id = name):",
    list(services),
    "",
    "STAFF (id = name):",
    list(staff),
    "",
    "ADD-ONS (id = name):",
    list(addons),
  ].join("\n");
}

export const waiverUser = (today: string, pages: number) =>
  `Today is ${today} (Philippines). Here ${pages === 1 ? "is 1 photo" : `are ${pages} photos`} of one client's waiver papers (in the order staff took them). Read them.`;

/** What the form gets: filled values, and the fields left blank for staff to confirm. */
export type WaiverFill = {
  client: string | null;
  fbName: string | null;
  date: string | null;
  branch: string | null;
  serviceId: string | null;
  serviceWritten: string | null;
  amount: number | null;
  leadId: string | null;
  /** "" = clearly no assistant. */
  assistId: string | null;
  addons: { id: string; amount: number }[];
  /** Other services of the visit read clearly (for the "More services" rows). */
  more: { id: string; amount: number }[];
  /** Package session number, when written clearly. */
  sessionNo: number | null;
  packagePaid: boolean;
  paidToday: number | null;
  dpBefore: number | null;
  /** "Cash ₱3,000 + GCash ₱5,250" */
  payments: string;
  /** Things staff should check (papers disagree, unclear extra services, totals that don't add up). */
  checks: string[];
  /** Field keys left blank because they were unclear (client, service, amount, lead, assist, addons, date, branch). */
  confirm: string[];
  /** What was written for each unclear field, to show beside it. */
  written: Record<string, string>;
  unsigned: number[];
  note: string;
  notWaiver: boolean;
};

const money = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null);
const tidy = (s: string | null | undefined, max = 120) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length >= 2 ? t.slice(0, max) : null;
};
const isDate = (s: string | null | undefined, today: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && s <= today;

/**
 * Turns the reader's answer into a fill plan. Only clear values that also check out (an id from the lists, a sane amount, a
 * real date not after today) are filled; everything else is left blank and listed in confirm. Fields the waiver simply
 * doesn't have stay blank WITHOUT a confirm flag: staff fill them as usual.
 */
export function waiverFill(raw: RawWaiver, lists: { services: Choice[]; staff: Choice[]; addons: Choice[]; today: string }): WaiverFill {
  const confirm: string[] = [];
  const written: Record<string, string> = {};
  const ids = (l: Choice[]) => new Set(l.map((x) => x.id));
  const svcIds = ids(lists.services), staffIds = ids(lists.staff), addonIds = ids(lists.addons);
  const take = <T,>(key: string, r: Read<T> | undefined, ok: (v: T) => boolean, shown?: string | null): T | null => {
    if (!r || r.value === null || r.value === undefined || r.value === "") {
      if (r && !r.clear) { confirm.push(key); if (shown) written[key] = shown; }
      return null;
    }
    if (r.clear && ok(r.value)) return r.value;
    confirm.push(key);
    const w = shown ?? String(r.value);
    if (w) written[key] = w;
    return null;
  };
  const client = take("client", { ...raw.client_name, value: tidy(raw.client_name?.value) }, () => true);
  const fbName = take("fb", { ...raw.fb_username, value: tidy(raw.fb_username?.value) }, () => true);
  const date = take("date", raw.date, (v) => isDate(v, lists.today));
  const branch = take("branch", raw.branch, (v) => (WAIVER_BRANCHES as readonly string[]).includes(v));
  const serviceWritten = tidy(raw.service_written, 200);
  const serviceId = take("service", raw.service_id, (v) => svcIds.has(v), serviceWritten);
  if (!serviceId && !confirm.includes("service") && serviceWritten) { confirm.push("service"); written.service = serviceWritten; }
  const amount = take("amount", { ...raw.amount, value: money(raw.amount?.value) }, () => true);
  const leadId = take("lead", raw.lead_id, (v) => staffIds.has(v), tidy(raw.lead_written));
  if (!leadId && !confirm.includes("lead") && tidy(raw.lead_written)) { confirm.push("lead"); written.lead = tidy(raw.lead_written)!; }
  const assistRaw = take("assist", raw.assist_id, (v) => v === "NONE" || staffIds.has(v), tidy(raw.assist_written));
  if (!assistRaw && !confirm.includes("assist") && tidy(raw.assist_written)) { confirm.push("assist"); written.assist = tidy(raw.assist_written)!; }
  const assistId = assistRaw === "NONE" ? "" : assistRaw;
  // The lead and the assist can't be the same person.
  if (leadId && assistId && leadId === assistId) { confirm.push("assist"); written.assist = tidy(raw.assist_written) ?? ""; }
  const addons: { id: string; amount: number }[] = [];
  const unclearAddons: string[] = [];
  for (const a of raw.addons ?? []) {
    const amt = money(a.amount);
    if (a.clear && a.addon_id && addonIds.has(a.addon_id) && amt !== null && !addons.some((x) => x.id === a.addon_id)) addons.push({ id: a.addon_id, amount: amt });
    else if (tidy(a.written)) unclearAddons.push(`${tidy(a.written)}${amt !== null ? ` ₱${amt.toLocaleString("en-PH")}` : ""}`);
  }
  if (unclearAddons.length) { confirm.push("addons"); written.addons = unclearAddons.join(", "); }
  const checks: string[] = [];
  const peso = (n: number) => `₱${n.toLocaleString("en-PH")}`;
  const more: { id: string; amount: number }[] = [];
  for (const m of raw.more_services ?? []) {
    const amt = money(m.amount);
    if (m.clear && m.service_id && svcIds.has(m.service_id) && amt !== null && m.service_id !== serviceId && !more.some((x) => x.id === m.service_id)) more.push({ id: m.service_id, amount: amt });
    else if (tidy(m.written)) checks.push(`The waiver also lists "${tidy(m.written)}"${amt !== null ? ` (${peso(amt)})` : ""}. Add it under More services if it was done today.`);
  }
  const sn = raw.session_no;
  const sessionNo = sn && sn.clear && typeof sn.value === "number" && Number.isInteger(sn.value) && sn.value >= 1 && sn.value <= 30 ? sn.value : null;
  const paidToday = raw.paid_today?.clear ? money(raw.paid_today.value) : null;
  const dpBefore = money(raw.dp_before ?? null);
  const payments = (raw.payments ?? []).filter((p) => tidy(p.method)).map((p) => `${tidy(p.method, 40)}${money(p.amount) !== null ? ` ${peso(money(p.amount)!)}` : ""}`).join(" + ");
  for (const m of raw.mismatches ?? []) { const t = tidy(m, 240); if (t && !checks.includes(t)) checks.push(t); }
  // Our own sum check: what the form will hold vs what the papers say was paid today.
  if (paidToday !== null && amount !== null && !confirm.includes("addons")) {
    const sum = amount + addons.reduce((a, x) => a + x.amount, 0) + more.reduce((a, x) => a + x.amount, 0);
    if (Math.abs(sum - paidToday) >= 1 && !(raw.more_services ?? []).some((m) => !m.clear)) checks.push(`The amounts filled add up to ${peso(sum)}, but the waiver says ${peso(paidToday)} was paid today. Check the amounts.`);
  }
  const unsigned = [raw.signed_page1 === false ? 1 : 0, raw.signed_page2 === false ? 2 : 0].filter(Boolean);
  return {
    client, fbName, date, branch, serviceId, serviceWritten, amount, leadId,
    assistId: confirm.includes("assist") ? null : assistId,
    addons, more, sessionNo, packagePaid: raw.package_already_paid === true, paidToday, dpBefore, payments, checks,
    confirm: [...new Set(confirm)], written, unsigned, note: tidy(raw.note, 300) ?? "", notWaiver: raw.is_waiver === false,
  };
}

/** Lower-case letters only, for comparing names. */
export const nameKey = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z]/g, "");

/**
 * The arrived booking this waiver belongs to (booking-centric receiving: the sale is logged from the booking). Matches the
 * written Facebook/IG name or the client's name to a booking's Facebook or waiver name; only a single clear match counts.
 */
export function matchBooking<B extends { id: string; fbName: string; waiverName: string | null }>(list: B[], fill: Pick<WaiverFill, "client" | "fbName">): B | null {
  const keys = [fill.fbName, fill.client].filter((x): x is string => !!x).map(nameKey).filter((k) => k.length >= 4);
  if (!keys.length) return null;
  const hits = list.filter((b) => [b.fbName, b.waiverName].some((n) => n && keys.includes(nameKey(n))));
  return hits.length === 1 ? hits[0] : null;
}
