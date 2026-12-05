import { describe, expect, it } from "vitest";
import { matchBooking, waiverFill, waiverSystem, type RawWaiver } from "../../src/lib/waiverRead";

const services = [{ id: "s-hiko", name: "Hiko Deluxe" }, { id: "s-uvl", name: "Ultra V Lift" }];
const staff = [{ id: "e-joy", name: "Joy Santos" }, { id: "e-ana", name: "Ana Cruz" }];
const addons = [{ id: "a-facial", name: "Facial" }, { id: "a-mup", name: "Mupirocin" }];
const lists = { services, staff, addons, today: "2026-12-05" };
const r = <T,>(value: T | null, clear = true) => ({ value, clear });
const base: RawWaiver = {
  is_waiver: true, client_name: r("Maria  Santos"), fb_username: r("Maria Santos Reyes"), date: r("2026-12-05"), branch: r("QC Main"),
  service_written: "Hiko", service_id: r("s-hiko"), amount: r(8999), grand_total: r(9499), lead_written: "Joy", lead_id: r("e-joy"),
  assist_written: null, assist_id: r("NONE"), addons: [{ written: "Facial", addon_id: "a-facial", amount: 500, clear: true }],
  signed_page1: true, signed_page2: true, note: "",
};

describe("waiver scan fill plan", () => {
  it("fills every clearly read field and asks nothing", () => {
    const f = waiverFill(base, lists);
    expect(f).toMatchObject({ client: "Maria Santos", fbName: "Maria Santos Reyes", date: "2026-12-05", branch: "QC Main", serviceId: "s-hiko", amount: 8999, leadId: "e-joy", assistId: "", addons: [{ id: "a-facial", amount: 500 }] });
    expect(f.confirm).toEqual([]);
    expect(f.unsigned).toEqual([]);
  });
  it("leaves unclear fields blank, asks to confirm them, and keeps what was written as a hint", () => {
    const f = waiverFill({ ...base, client_name: r("Maria Sant?s", false), amount: r(8999, false), lead_written: "Jo", lead_id: r("e-joy", false) }, lists);
    expect(f.client).toBeNull(); expect(f.amount).toBeNull(); expect(f.leadId).toBeNull();
    expect(f.confirm).toEqual(["client", "amount", "lead"]);
    expect(f.written).toMatchObject({ client: "Maria Sant?s", amount: "8999", lead: "Jo" });
  });
  it("an unreadable field with nothing written is still asked", () => {
    expect(waiverFill({ ...base, client_name: r(null, false) }, lists).confirm).toEqual(["client"]);
  });
  it("a field the waiver simply doesn't have stays blank without asking", () => {
    const f = waiverFill({ ...base, lead_written: null, lead_id: r(null), assist_id: r(null), addons: [], amount: r(null) }, lists);
    expect(f.leadId).toBeNull(); expect(f.assistId).toBeNull(); expect(f.amount).toBeNull();
    expect(f.confirm).toEqual([]);
  });
  it("never trusts an id or value that doesn't check out", () => {
    const f = waiverFill({ ...base, service_id: r("s-unknown"), lead_id: r("e-nobody"), date: r("2026-12-25"), branch: r("Cebu") }, lists);
    expect(f.serviceId).toBeNull(); expect(f.leadId).toBeNull(); expect(f.date).toBeNull(); expect(f.branch).toBeNull();
    expect(f.confirm).toEqual(["date", "branch", "service", "lead"]);
    expect(f.written.service).toBe("Hiko");
  });
  it("written service or staff that matched nothing is asked", () => {
    const f = waiverFill({ ...base, service_id: r(null), lead_id: r(null) }, lists);
    expect(f.confirm).toEqual(["service", "lead"]);
  });
  it("the same person can't be lead and assist", () => {
    const f = waiverFill({ ...base, assist_written: "Joy", assist_id: r("e-joy") }, lists);
    expect(f.leadId).toBe("e-joy"); expect(f.assistId).toBeNull(); expect(f.confirm).toContain("assist");
  });
  it("unclear or unknown add-on lines are asked, clear ones filled", () => {
    const f = waiverFill({ ...base, addons: [{ written: "Facial", addon_id: "a-facial", amount: 500, clear: true }, { written: "Diamond tp", addon_id: null, amount: 300, clear: false }] }, lists);
    expect(f.addons).toEqual([{ id: "a-facial", amount: 500 }]);
    expect(f.confirm).toEqual(["addons"]);
    expect(f.written.addons).toBe("Diamond tp ₱300");
  });
  it("flags pages without the client's signature, and photos that aren't a waiver", () => {
    expect(waiverFill({ ...base, signed_page2: false }, lists).unsigned).toEqual([2]);
    expect(waiverFill({ ...base, is_waiver: false }, lists).notWaiver).toBe(true);
  });
  it("tells the reader the lists by id", () => {
    const t = waiverSystem(services, staff, addons);
    expect(t).toContain("s-hiko = Hiko Deluxe"); expect(t).toContain("e-ana = Ana Cruz"); expect(t).toContain("a-mup = Mupirocin");
  });
});

describe("finding the arrived booking", () => {
  const list = [
    { id: "b1", fbName: "Maria Santos Reyes", waiverName: null },
    { id: "b2", fbName: "Ana Lim", waiverName: "Anabelle Lim" },
    { id: "b3", fbName: "Rose", waiverName: null },
    { id: "b4", fbName: "Rose", waiverName: null },
  ];
  it("matches the Facebook name or the client's name, ignoring case, spaces and dots", () => {
    expect(matchBooking(list, { client: "Someone", fbName: "maria santos-reyes" })?.id).toBe("b1");
    expect(matchBooking(list, { client: "ANABELLE LIM", fbName: null })?.id).toBe("b2");
  });
  it("only a single clear match counts", () => {
    expect(matchBooking(list, { client: "Rose", fbName: null })).toBeNull();
    expect(matchBooking(list, { client: "Nobody Here", fbName: null })).toBeNull();
    expect(matchBooking(list, { client: null, fbName: null })).toBeNull();
  });
});
