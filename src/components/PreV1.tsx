import { isPreV1, V1_LABEL } from "@/lib/v1";

/** v1.0.0 (CHRIS Dec 2): the small grey "pre-v1" chip for anything dated before Dec 1, 2026. */
export function PreV1Tag({ className = "" }: { className?: string }) {
  return <span className={`prev1-tag ${className}`} title={`Before v1 (${V1_LABEL}): correct, but not official v1 data`}>pre-v1</span>;
}

/** One quiet line under a header when the range shown starts before v1. Renders nothing otherwise. */
export function PreV1Note({ start, what = "This range" }: { start: string; what?: string }) {
  if (!isPreV1(start)) return null;
  return (
    <p className="prev1-note small"><PreV1Tag /> {what} includes days before {V1_LABEL}. Those figures are correct, but they are not v1 data.</p>
  );
}
