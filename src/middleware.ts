import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { VERIFIED_USER_HEADER } from "@/lib/supabase/verified";

const PUBLIC_PATHS = ["/login", "/join", "/auth/confirm"];

// Refreshes the Supabase session cookie and sends signed-out visitors to /login.
// This is convenience only: every page, action and database call re-checks access itself.
export async function middleware(request: NextRequest) {
  // Speed (v0.106.13): the user checked here is handed to the page in a request header, so requireAccess doesn't ask Supabase
  // a second time. A copy of that header sent by the browser is always removed first, so only this check can set it.
  request.headers.delete(VERIFIED_USER_HEADER);
  // Only credential-free Vercel preview builds have this static sample. Never forward a
  // preview request to an authenticated handler or accept a mutation in sample mode.
  if (process.env.VERCEL_ENV === "preview" && !process.env.NEXT_PUBLIC_SUPABASE_URL && !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    const path = request.nextUrl.pathname;
    if (!["GET", "HEAD"].includes(request.method) || !["/", "/login", "/bookings", "/me", "/visit-preview.html"].includes(path)) {
      return new NextResponse(null, { status: 404 });
    }
    if (path !== "/visit-preview.html") return NextResponse.redirect(new URL("/visit-preview.html", request.url));
    return NextResponse.next();
  }
  let response = NextResponse.next({ request });
  const refreshed: { name: string; value: string; options: Parameters<typeof response.cookies.set>[2] }[] = [];
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => { response.cookies.set(name, value, options); refreshed.push({ name, value, options }); });
      },
    },
  });
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const isPublic = PUBLIC_PATHS.some((p) => request.nextUrl.pathname.startsWith(p));
  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  if (user) {
    const headers = new Headers(request.headers); // includes any refreshed session cookie
    headers.set(VERIFIED_USER_HEADER, user.id);
    response = NextResponse.next({ request: { headers } });
    refreshed.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|hermosa-logo.png|hermosa-logo-transparent.png|hermosa-logo-dark.png|manifest.webmanifest|sw.js|app-icons/|api/push|api/meta/webhook|api/exports/revenue|api/ads/windsor-sync|privacy).*)"],
};
