/** chat_people returns colleagues only. Include the signed-in actor without expanding directory access. */
export function visitNames(people: unknown, viewer: { user_id: string; display_name: string }): Record<string, string> {
  const names = Object.fromEntries((Array.isArray(people) ? people : []).map(p => [p.id, p.name]));
  if (viewer.display_name?.trim()) names[viewer.user_id] = viewer.display_name.trim();
  return names;
}

export const visitActor = (name?: string) => name?.trim().replace(/^ma\.?\s+/i, "").split(/\s+/)[0] || "Staff";
