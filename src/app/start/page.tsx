import { redirect } from "next/navigation";

/**
 * Kept so links and installed apps saved during v1.11.0 (Dec 7) still work. Since v1.12.1 (CHRIS Dec 8) everyone lands as
 * before: the app icon opens Home, anything else the usual start page.
 */
export default async function Start({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  redirect((await searchParams).app ? "/me" : "/");
}
