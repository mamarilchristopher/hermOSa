import { loadInbox } from "@/app/inbox/actions";

// The bell's to-dos and notices (v1.0.1 speed). A plain request instead of a server action: server actions share one queue
// with page changes in the browser, so a slow bell check could make the next tap wait behind it.
export const dynamic = "force-dynamic";
export async function GET() {
  const inbox = await loadInbox();
  return Response.json(inbox, { headers: { "Cache-Control": "no-store" } });
}
