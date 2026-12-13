/**
 * v1.20.1 (CHRIS Dec 13 2026): Barbie Arms Trio session 2 or 3 is saved as the "Barbie Arms Trio 2nd dose" /
 * "3rd dose" item, which pays the set ₱50 (update-0129). Logged under the Trio itself, a ₱2,000 2nd session paid less
 * than the Trio's price, so it fell back to 5% (₱100).
 */
export const isBarbieTrio = (name: string) => /^\s*barbie\s*arms?\s*trio\s*$/i.test(name);

export function barbieDoseFor(name: string, session: number, services: { id: string; name: string; active?: boolean | null }[]): string | null {
  if (!isBarbieTrio(name) || (session !== 2 && session !== 3)) return null;
  const want = session === 2 ? /(2nd|second)/i : /(3rd|third)/i;
  const hit = services.find((s) => s.active !== false && /barbie\s*arms?/i.test(s.name) && want.test(s.name) && !/all\s*doses/i.test(s.name));
  return hit?.id ?? null;
}
