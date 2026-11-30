/**
 * Request header that middleware sets to the signed-in user's id after it has checked the session with Supabase
 * (auth.getUser). Middleware deletes any copy the browser sends before setting it, so pages can trust it and skip a
 * second check. It is only a "signed in?" shortcut: every database read still runs with the session's own token under RLS.
 */
export const VERIFIED_USER_HEADER = "x-hermosa-verified-user";
