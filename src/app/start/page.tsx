import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/access";
import { isOwnerGrant } from "@/lib/hubs";

/**
 * Where you land after signing in or opening the installed app (CHRIS Dec 7, v1.11.0): owners on the Founder dashboard;
 * everyone else as before (sign-in: Sales for management, Home for staff; the app icon: Home).
 */
export default async function Start({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const { access } = await requireAccess();
  if (isOwnerGrant(access.grants)) redirect("/business/founder");
  redirect((await searchParams).app ? "/me" : "/");
}
