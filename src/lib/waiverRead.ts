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
    "Where things usually are (older or different versions of the form may move or lack some of these; read whatever is there):",
    "- Page 1: Branch tick boxes (QC Main, Fairview, Marikina, Sta. Maria), Full name, Date, Date of birth / Age, Address, Active mobile no., Procedure,",
    "  a consent paragraph \"I, ____ permit Hermosa Aesthetics to perform ____ on me\", and the client's name and signature with a date at the bottom.",
    "- Page 2: \"After the procedure\" statements, the client's signature and date, and a box FOR CLINIC STAFF with: Lead aesthetician, Assist,",
    "  Client's Facebook / IG username, Package availed and Amount (₱), add-on lines (e.g. Facial, Diamond tip, Mupirocin, Clindamycin) with amounts, and Grand total.",
    "",
    "The most important rule: only fill a field when you can read it clearly. When handwriting is unclear, smudged, cut off, crossed out, or you would be",
    "guessing between two readings, set clear to false (you may still give your best reading as value). When a field is empty or missing, value null, clear true.",
    "Never invent anything. Never read a value from one field into another (the client's name is never the staff member's name).",
    "",
    "Fields:",
    "- client_name: the client's full name as written (Full name line, or the \"I, ____\" line, or the printed name by the signature). Use normal capitalisation (\"Maria Santos\").",
    "- fb_username: the client's Facebook or Instagram name or username as written.",
    "- date: the date the form was signed, YYYY-MM-DD. Philippine dates are written month/day/year. A date without a year is in the current year unless that would be after today.",
    "- branch: which branch box is ticked, exactly one of: " + WAIVER_BRANCHES.join(", ") + ". Null if none is ticked.",
    "- service_written: the procedure or package exactly as written (Procedure line, the consent line, or Package availed).",
    "- service_id: the id of the matching service from the SERVICES list below. Match the meaning, not just letters: e.g. \"Hiko\" or \"nose thread\" means a Hiko service,",
    "  \"UV lift\" means Ultra V Lift, \"botox\" or \"jaw\" means Jawtox. If the writing could match more than one service in the list (e.g. it says \"Hiko\" but the list has",
    "  several Hiko packages and the form doesn't say which), give your best id with clear false.",
    "- amount: the amount paid for the main service or package (the Amount next to Package availed), a number with no peso sign or commas.",
    "- grand_total: the Grand total, if written.",
    "- lead_written / lead_id: the Lead aesthetician as written, and the matching id from the STAFF list (staff often write a first name or nickname; match it only if",
    "  exactly one staff member fits, otherwise clear false).",
    "- assist_written / assist_id: the Assist line the same way. If the Assist line is there and clearly empty or says none / N/A, assist_id value \"NONE\", clear true.",
    "- addons: one row per add-on line that has an amount or a tick (skip empty lines). addon_id = the matching id from the ADD-ONS list, or null if none fits.",
    "- signed_page1 / signed_page2: true when that page has the client's signature.",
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
  `Today is ${today} (Philippines). Here ${pages === 1 ? "is 1 page" : `are ${pages} pages`} of one client's waiver. Read it.`;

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
  const unsigned = [raw.signed_page1 === false ? 1 : 0, raw.signed_page2 === false ? 2 : 0].filter(Boolean);
  return {
    client, fbName, date, branch, serviceId, serviceWritten, amount, leadId,
    assistId: confirm.includes("assist") ? null : assistId,
    addons, confirm: [...new Set(confirm)], written, unsigned, note: tidy(raw.note, 300) ?? "", notWaiver: raw.is_waiver === false,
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
