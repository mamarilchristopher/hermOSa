import { afterAll, beforeAll, expect, it } from "vitest";
import { Person, TestDb } from "./harness";

let db: TestDb, csr: Person, staff: Person, other: Person;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
beforeAll(async () => {
  db = await TestDb.create();
  csr = await db.person("CSR", [["CSR", null]]);
  staff = await db.person("Staff", [["CLINICIAN", "FAIRVIEW"]]);
  other = await db.person("Other", [["CLINICIAN", "QC_MAIN"]]);
  await db.timeIn(staff, "FAIRVIEW");
  await db.timeIn(other, "QC_MAIN");
});
afterAll(async () => db?.close());

async function make(...steps: string[]) {
  const b = await db.rpc(csr,"aal1","save_booking",[null,"DEMO Client",null,"CALL","Hiko",today,null,db.branches.FAIRVIEW,30000,today,false,"Keep",null]);
  expect(b.ok).toBe(true);
  for (const step of steps) expect((await db.rpc(csr,"aal1","set_booking_status",[b.id,step,null,null])).ok).toBe(true);
  return b.id as string;
}
async function read(id: string, who=csr) {
  return (await db.rpc(who,"aal1","visit_updates",[[id]]))[id];
}
function undo(id: string, r: {event: string; updated: string}, who=csr) {
  return db.rpc(who,"aal1","undo_visit_update",[id,r.event,r.updated,today,db.branches.FAIRVIEW]);
}
it.each([
  ["BOOKED","ARRIVED"], ["BOOKED","ARRIVING"], ["CONFIRMED","ARRIVED"], ["ARRIVING","ARRIVED"],
])("restores %s following %s exactly once", async (prior, status) => {
  const id = await make(...(prior==="BOOKED"?[]:[prior]),status);
  const r = await read(id);
  expect(r.target).toBe(prior);
  const results = await Promise.all([undo(id,r),undo(id,r)]);
  expect(results.filter(x=>x.ok)).toHaveLength(1);
  expect((await db.sql("select status, deposit_cents, note, appointment_date::text as day from bookings where id=$1",[id])).rows[0])
    .toEqual({status:prior,deposit_cents:30000,note:"Keep",day:today});
  const latest = await read(id);
  expect(latest.event).toBeNull();
  expect(latest.history[0]).toMatchObject({actor:csr.appUserId,undo:true,from:status,to:prior});
  expect(latest.history[1]).toMatchObject({undo:false,to:status});
});
it("rechecks roles, time-in and server-selected target", async () => {
  const id = await make("ARRIVED");
  const r = await read(id);
  expect(await read(id,other)).toBeUndefined();
  expect((await undo(id,r,other)).ok).toBe(false);
  expect((await undo(id,r,staff)).error).toBe("FORBIDDEN");
  expect((await read(id,staff)).event).toBeNull();
  expect((await undo(id,{...r,event:"0"})).ok).toBe(false);
  const allowed = await make("ARRIVING","ARRIVED");
  expect((await undo(allowed,await read(allowed,staff),staff)).ok).toBe(true);
});
it("rejects stale previews and preserves a subsequent note after review", async () => {
  const id = await make("ARRIVED");
  const r = await read(id);
  await db.rpc(staff,"aal1","set_booking_status",[id,"NOTE",null,"Keep this too"]);
  expect((await undo(id,r)).error).toBe("STALE");
  expect((await undo(id,await read(id))).ok).toBe(true);
  expect((await db.sql("select status_note from bookings where id=$1",[id])).rows[0].status_note).toBe("Keep this too");
});
it("never guesses missing history or reverts a move or cancellation", async () => {
  const id = await make();
  await db.sql("update bookings set status='ARRIVED' where id=$1",[id]);
  expect((await read(id)).target).toBeNull();
  for (const decision of ["RESCHEDULED","CANCELLED"]) {
    const b = await make("ARRIVED");
    const old = await read(b);
    const next = new Date(Date.parse(today)+86400000).toISOString().slice(0,10);
    expect((await db.rpc(csr,"aal1","set_booking_status",[b,decision,next,"Change requested"])).ok).toBe(true);
    expect((await undo(b,old)).ok).toBe(false);
    expect((await read(b)).event).toBeNull();
  }
});
