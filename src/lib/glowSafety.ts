/** Glow Up Year safety checklist before purchase (CHRIS Dec 11 2026; same wording as the printed A4). The treatment checks
 *  shown are the ones for the services in the client's plan, found by the part's code or name. */
export const GENERAL_CHECKS = [
  "Pregnant, breastfeeding, or planning to get pregnant this year",
  "Allergies to medicines, anesthetic/numbing cream (e.g. lidocaine), latex, soy, eggs or any food",
  "Past allergic reaction to an aesthetic treatment, drip or injection",
  "Taking blood thinners or daily aspirin, or has a bleeding or clotting disorder",
  "Diabetes or high blood pressure (write if controlled and the medicines)",
  "Heart, kidney or liver disease; kidney stones",
  "Autoimmune condition (e.g. lupus, psoriasis flare-ups) or a weak immune system",
  "Cancer or cancer treatment now or in the last 5 years",
  "Epilepsy or seizures; history of fainting with needles",
  "Pacemaker, metal plates or implants, or any electronic implant",
  "Keloid or raised scars",
  "Took isotretinoin (e.g. Accutane) in the last 6 months",
  "Surgery, fillers, threads or any face/body procedure in the last 6 months (write area + date)",
  "Active skin infection, open wound, cold sore, rash or sunburn right now",
  "Other medicines, vitamins or supplements taken daily",
];

type Check = { title: string; check: string; match: RegExp };
const CHECKS: Check[] = [
  { title: "Ultra V Lift and mono thread lift", match: /^(VL|M\d+)$|v ?lift|mono|thread/i,
    check: "Blood thinners or bleeding disorder; keloid scars; active infection or acne in the area; autoimmune condition; face surgery, fillers or threads in the last 6 months; dental work planned within 2 weeks" },
  { title: "HIFU Face & Neck", match: /^HF$|hifu face/i,
    check: "Pacemaker or metal implants in the area; open wounds or active acne; fillers in the area in the last 2 weeks; facial nerve problems" },
  { title: "Jawtox and V-Contour", match: /^(JAW|VC)$|jawtox|contour/i,
    check: "Nerve or muscle condition (e.g. myasthenia gravis); allergy to the product's ingredients; pregnant or breastfeeding; taking certain antibiotics (ask the doctor)" },
  { title: "Facials (Glass Skin Hydrafacial, Signature Facial)", match: /^(FAC|BDAY|SIGF)$|facial/i,
    check: "Aspirin or salicylic acid allergy; active rash, rosacea flare or sunburn; isotretinoin in the last 6 months" },
  { title: "Drips (Lux Queen, Brilliant)", match: /^(LQ|BR)$|drip|lux queen|brilliant/i,
    check: "Allergy to any drip ingredient or vitamin; G6PD deficiency; kidney disease or kidney stones; asthma; pregnant or breastfeeding; fainting with needles" },
  { title: "Barbie Arms, Barbie Shoulder and Mesolipo", match: /^(BAR\d|SHO|MESO)$|barbie|mesolipo/i,
    check: "Allergy to the product's ingredients (ask the doctor; some contain soy); liver or kidney disease; diabetes; pregnant or breastfeeding; blood thinners; skin infection in the area" },
  { title: "HIFU Arms and RF Body", match: /^(HB|RFB)$|hifu arms|rf body/i,
    check: "Pacemaker, metal implants or electronic implant; pregnant; open wounds or infection in the area; recent surgery in the area" },
];

/** The treatment checks for a plan's parts (each check once, in the usual order). All of them when no parts are given. */
export function treatmentChecks(parts?: { code?: string; name: string }[] | null) {
  if (!parts) return CHECKS.map(({ title, check }) => ({ title, check }));
  return CHECKS.filter((c) => parts.some((p) => (p.code && c.match.test(p.code)) || c.match.test(p.name))).map(({ title, check }) => ({ title, check }));
}
