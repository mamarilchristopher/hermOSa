// Expenses has two views (CHRIS Dec 2): the month dashboard and All entries (every expense up to now, day by day).
import Link from "next/link";

export function ExpenseViews({ on, branch }: { on: "dashboard" | "all"; branch: string }) {
  const q = branch ? `?branch=${branch}` : "";
  return (
    <nav className="segmented exp-views" aria-label="Expenses view">
      <Link href={`/business/expenses${q}`} className={on === "dashboard" ? "on" : ""} aria-current={on === "dashboard" ? "page" : undefined}>Dashboard</Link>
      <Link href={`/business/expenses/all${q}`} className={on === "all" ? "on" : ""} aria-current={on === "all" ? "page" : undefined}>All entries</Link>
    </nav>
  );
}
