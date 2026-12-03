/**
 * v1.3.0 (CHRIS Dec 3, update-0116): CMAs and other clinic staff see only the bookings of the branch they timed in at
 * today. CSRs, owners, the GM and management see every branch. Returns null for "every branch", else the branch ids
 * (empty = not timed in yet today). Until update-0116 runs, everyone keeps seeing every branch.
 */
type Rpc = { rpc: (fn: string) => PromiseLike<{ data: unknown; error: unknown }> };

export async function bookingBranches(supabase: Rpc): Promise<string[] | null> {
  const { data, error } = await supabase.rpc("my_booking_branches");
  if (error || !data || typeof data !== "object") return null;
  const d = data as { all?: boolean; branches?: unknown };
  if (d.all) return null;
  return Array.isArray(d.branches) ? d.branches.filter((x): x is string => typeof x === "string") : [];
}
