// Service order in every service list (CHRIS, Nov 26): his price-list order, best sellers first.
// Services not on this list (added later) come after, A to Z.
// CHRIS Nov 28 (v0.103.3): his top 10 most used services come first, in this exact order (a second name on a row is
// another spelling of the same service).
const TOP = [
  ["Hiko Deluxe"], ["Ultra Max Hiko"], ["Ultra VLift"], ["Lux Queen 10+3"], ["Lux Queen 5+1"], ["Brilliant 10+3"], ["Brilliant 5+1"],
  ["Barbie Arms Trio"], ["Barbie Arms Trio (All Doses)"], ["Face Botox (per area)", "Face Botox Package", "Face Botox"], ["Lemon Bottle Face", "Lemon Bottle Face Single Session"],
];
const ORDER = [
  "Hiko Deluxe", "Hiko Pro", "Ultra Max Hiko", "Diamond Tip (No Alartox)", "Diamond Tip (with Alartox)", "Additional per Thread",
  "Alar Botox", "Fox Eye", "Hexalift", "Ultra VLift", "Barbie Arms Trio", "Barbie Arms Trio (All Doses)",
  "Additional Mono Thread (20pcs)", "Additional Mono Thread (30pcs)", "Additional Mono Thread (50pcs)", "Fillers", "Signature facial",
  "Diamond Peel", "Acne Control", "Glass Skin Hydrafacial", "Carbon Laser Face", "Acne Control + PDT", "Acne Control + PDT 4+1", "Acne Control + PDT + Kanolone",
  "Kanolone", "Hifu Face and Neck", "Hifu Face and Neck 2+1", "Hifu Arms", "Hifu Tummy", "Hifu Back Fat", "Microshading", "Lip Blushing", "BB Glow",
  "BB Glow with BB Blush", "Warts Removal Face", "Warts Removal Face and Neck", "Warts Removal Whole Body", "Skin tag Face",
  "Skin Tag Face and Neck", "Skin Tag Whole Body", "VContour", "VContour 10+3", "VContour 5+1", "Mesolipo Arms/Tummy/Love Handle/ Backfat", "Mesolipo (Double Dose)", "Mesolipo 6+3", "Mesolipo 3+1", "Sweatox", "Jawtox",
  "Barbie Shoulder", "RF Face Single Session", "RF Body Single Session", "Face Botox Package",
  "Botox: Forehead/Crowsfeet/Frownline/Nasal Fold (PER UNIT)", "Botox: Undereye (PER UNIT)", "UA Whitening Single session",
  "UA Carbon Laser", "Lemon Bottle Face Single Session", "Lemon Bottle Arms/Love Handle/Backfat/Love Handle Single Session", "Lemon Bottle (Double Dose)",
  "Lux Queen Single Session", "Lux Queen 10+3", "Lux Queen 5+1", "Illumina Single Session", "Illumina 10+3", "Illumina 5+1",
  "Brilliant Single Session", "Brilliant 10+3", "Brilliant 5+1", "L-Carnitine",
  "Diode Upper Lip (Male)", "Diode Upper Lip (Female)", "Diode Lower Lip (Male)", "Diode Lower Lip (Female)", "Diode Full Face",
  "Diode Underarms", "Diode Arms", "Diode Half Leg", "Diode Full Legs", "Diode Bikini Line", "Diode Beard (Male)", "Diode Upper Neck (Male)",
  // update-0134 (CHRIS Dec 13): NovoForm single sessions next to the NovoForm packages.
  "NovoForm Phase 1 Single Session", "NovoForm Phase 1 (4+1)", "NovoForm Phase 2 Single Session", "NovoForm Phase 2 (4+1)",
  "NovoForm Phase 3 Single Session", "NovoForm Phase 3 (4+1)", "NovoForm Phase 4 Single Session", "NovoForm Phase 4 (4+1)",
];
import { isDpService } from "./commission";
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const RANK = new Map<string, number>();
TOP.forEach((names, i) => names.forEach((n) => RANK.set(key(n), i)));
ORDER.forEach((n, i) => { if (!RANK.has(key(n))) RANK.set(key(n), TOP.length + i); });

// CHRIS Dec 4 (update-0120): down payment services ("Downpayment: Hiko") come right after the top sellers, so they are easy to find.
const rank = (name: string) => (isDpService(name) ? TOP.length - 0.5 : RANK.get(key(name)) ?? Infinity);

export function sortServices<T extends { name: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const ra = rank(a.name), rb = rank(b.name);
    return ra !== rb ? ra - rb : a.name.localeCompare(b.name);
  });
}

/** The temporary phone-test service (CHRIS, Nov 26). */
export const isTestService = (name: string | null | undefined) => !!name && key(name).startsWith("testservice");
