import type { Feed, FeedRow } from "@/lib/adsAdvisor";

/**
 * Live check (CHRIS Dec 2: "check at least once daily or even real time if the changes have been made already").
 * When the Meta token is set (Cloudflare secret META_SYSTEM_TOKEN, with ads_read and the 4 ad accounts assigned),
 * the Ad advisor asks Meta for the current settings of the ad sets and ads in its feed each time the page opens:
 * targeting, on/off and daily budgets. Those replace the feed's last known values, so a fix made in Meta drops its card
 * right away instead of waiting for the daily feed. Spend and chats still come from the feed.
 * Any failure falls back to the feed quietly; the page says which one it used.
 */
const GRAPH = "https://graph.facebook.com/v23.0";

export type LiveCheck = { on: boolean; ok: boolean; at: string | null; sets: number; error?: string };

type SetLive = { id: string; effective_status?: string; daily_budget?: string; targeting?: unknown; campaign?: { id?: string; daily_budget?: string; effective_status?: string } };
type AdLive = { id: string; effective_status?: string };

async function ids<T>(token: string, list: string[], fields: string): Promise<Record<string, T>> {
  const out: Record<string, T> = {};
  const chunks: string[][] = [];
  for (let i = 0; i < list.length; i += 50) chunks.push(list.slice(i, i + 50));
  await Promise.all(chunks.map(async (c) => {
    const q = new URLSearchParams({ ids: c.join(","), fields, access_token: token });
    const r = await fetch(`${GRAPH}/?${q}`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
    const j = (await r.json().catch(() => ({}))) as Record<string, T> & { error?: { message?: string } };
    if (!r.ok || j.error) throw new Error(j.error?.message?.slice(0, 120) || `Meta said ${r.status}`);
    Object.assign(out, j);
  }));
  return out;
}

/** Patch the feed with Meta's live settings. Returns the feed to use (the same object, patched) and what happened. */
export async function liveOverlay(feed: Feed, recentFrom: string): Promise<LiveCheck> {
  const token = process.env.META_SYSTEM_TOKEN;
  if (!token) return { on: false, ok: false, at: null, sets: 0 };
  // Each ad's latest row: that's where the advisor reads on/off and budgets.
  const latest = new Map<string, FeedRow>();
  for (const r of feed.rows) {
    if (!r.aid || r.d < recentFrom) continue;
    const cur = latest.get(r.aid);
    if (!cur || r.d >= cur.d) latest.set(r.aid, r);
  }
  const setIds = [...new Set([...latest.values()].map((r) => r.sid).filter((x): x is string => !!x))];
  const adIds = [...latest.keys()];
  if (!setIds.length) return { on: true, ok: true, at: new Date().toISOString(), sets: 0 };
  try {
    const [sets, ads] = await Promise.all([
      ids<SetLive>(token, setIds, "effective_status,daily_budget,targeting,campaign{daily_budget,effective_status}"),
      ids<AdLive>(token, adIds, "effective_status"),
    ]);
    for (const [aid, r] of latest) {
      const s = r.sid ? sets[r.sid] : undefined, a = ads[aid];
      if (a?.effective_status) r.as = a.effective_status;
      if (!s) continue;
      if (s.effective_status) r.ss = s.effective_status;
      r.sb = s.daily_budget ? Number(s.daily_budget) : null;
      r.cb = s.campaign?.daily_budget ? Number(s.campaign.daily_budget) : null;
    }
    for (const [sid, s] of Object.entries(sets)) if (s.targeting) feed.targeting[sid] = JSON.stringify(s.targeting);
    return { on: true, ok: true, at: new Date().toISOString(), sets: Object.keys(sets).length };
  } catch (e) {
    return { on: true, ok: false, at: null, sets: 0, error: e instanceof Error ? e.message : "Meta didn't answer" };
  }
}
