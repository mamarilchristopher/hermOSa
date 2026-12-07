/** Meds (e.g. the Meds Package, Mupirocin, Clindamycin; services.is_meds) are optional take-home items, not services
 *  on the service list (CHRIS Dec 7), so every service sales ranking or analysis leaves them out. Sales totals keep them. */
export type SvcLite = { id: string; name: string; is_meds?: boolean | null };

export function medsIds(svcs: SvcLite[] | null | undefined): Set<string> {
  return new Set((svcs ?? []).filter((s) => s.is_meds).map((s) => s.id));
}

export function withoutMeds<T extends { service_id: string }>(logs: T[], svcs: SvcLite[] | null | undefined): T[] {
  const meds = medsIds(svcs);
  return meds.size ? logs.filter((l) => !meds.has(l.service_id)) : logs;
}
