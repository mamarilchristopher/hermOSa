/**
 * Starts a Supabase query now and returns a real Promise for it (speed, v0.106.13). A query builder is "lazy": it only sends
 * when it's awaited, and it sends again each time it's awaited. Wrapping it once lets a page start several reads together
 * and share one result between the places that need it.
 */
export function startNow<T>(query: PromiseLike<T>): Promise<T> {
  const p = Promise.resolve(query);
  p.catch(() => {}); // the caller awaits it; this only stops an early failure being reported as unhandled
  return p;
}
