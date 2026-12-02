/**
 * Hermosa OS v1 (CHRIS Dec 2, 2026): the app as it stood on Dec 2 became v1.0.0, and everything from Dec 1, 2026 onward
 * is official v1 data. Older figures stay and are still correct, labelled "pre-v1" (CHRIS chose "Labels only": a tag on
 * day lists, a note when a range or comparison reaches before this date; charts unchanged). Nothing in the database is changed.
 */
export const V1_FROM = "2026-12-01";
export const V1_LABEL = "Dec 1, 2026";

/** True for a YYYY-MM-DD day (or YYYY-MM month) before v1. */
export const isPreV1 = (d: string) => (d.length === 7 ? `${d}-01` : d) < V1_FROM;
/** Index of the first point at or after v1 in a list of days (or -1 when every point is pre-v1, 0 when none are). */
export const v1Index = (days: string[]) => days.findIndex((d) => !isPreV1(d));
/** " (pre-v1)" when a comparison window starts before v1, otherwise "". */
export const preV1Suffix = (start: string) => (isPreV1(start) ? " (pre-v1)" : "");
