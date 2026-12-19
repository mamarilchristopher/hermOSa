import { expect, it } from "vitest";
import { visitDetails } from "../../src/lib/visitDetails";

const row = { id:"a", branch_id:"north", appointment_date:"2026-12-19", status:"ARRIVED",
  updated_at:"r2", status_by:"op", status_at:"2026-12-18T23:12:00Z" };
const review = { updated:"r2", status:"ARRIVED", event:"previous", target:"ARRIVING", reason:null,
  history:[{actor:"op", at:row.status_at, undo:false, from:"ARRIVING", to:"ARRIVED"}] };
const names = { op:"Dani Cruz" };

it("uses the same Manila attribution, history and correction identity on both boards", () => {
  const d = visitDetails(row, {a:review}, names, true, false);
  expect(d.update?.actor).toBe("Dani");
  expect(d.update?.day).toContain("19");
  expect(d.history?.[0]).toContain("Arriving → Arrived · Dani");
  expect(d.undo).toEqual({event:"previous", updated:"r2", branch:"north", date:"2026-12-19", target:"Arriving"});
});

it("never offers undo on read-only, stale, sold, moved or unverified visits", () => {
  for (const d of [
    visitDetails(row, {a:review}, names, false, false),
    visitDetails(row, {a:review}, names, true, true),
    visitDetails(row, {a:review}, names, true, false, true),
    visitDetails(row, {a:{...review,updated:"r1"}}, names, true, false),
    visitDetails(row, {a:{...review,status:"ARRIVING"}}, names, true, false),
    visitDetails(row, null, names, true, false),
  ]) expect(d.undo).toBeUndefined();
});
