import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { adChatsFrom, validSignature } from "../../src/lib/metaWebhook";

const QC = "103117851723422";
const ref = { source: "ADS", type: "OPEN_THREAD", ad_id: "120200000000001", ads_context_data: { ad_title: "Hiko Deluxe Dec" } };

describe("Messenger webhook (update-0118)", () => {
  it("checks Meta's signature on the raw body", async () => {
    const body = JSON.stringify({ object: "page", entry: [] });
    const sig = "sha256=" + createHmac("sha256", "demo-secret").update(body).digest("hex");
    expect(await validSignature(body, sig, "demo-secret")).toBe(true);
    expect(await validSignature(body + " ", sig, "demo-secret")).toBe(false);
    expect(await validSignature(body, sig, "other")).toBe(false);
    expect(await validSignature(body, null, "demo-secret")).toBe(false);
  });

  it("keeps only chats from an ad, on a Hermosa page, wherever the referral sits", () => {
    const payload = {
      object: "page",
      entry: [{ id: QC, time: 1764800000000, messaging: [
        { sender: { id: "PSID1" }, recipient: { id: QC }, timestamp: 1764800000000, referral: ref }, // messaging_referrals
        { sender: { id: "PSID2" }, recipient: { id: QC }, timestamp: 1764800000000, message: { mid: "m", text: "hi", referral: ref } }, // first message
        { sender: { id: "PSID3" }, recipient: { id: QC }, timestamp: 1764800000000, message: { mid: "m", text: "hello" } }, // no ad
        { sender: { id: "PSID4" }, recipient: { id: QC }, timestamp: 1764800000000, referral: { source: "SHORTLINK", ref: "x" } }, // m.me link
        { sender: { id: QC }, recipient: { id: "PSID1" }, timestamp: 1764800000000, message: { is_echo: true, referral: ref } }, // our reply
        { sender: { id: "PSID5" }, recipient: { id: "999" }, timestamp: 1764800000000, referral: ref }, // not our page
      ] }],
    };
    const got = adChatsFrom(payload);
    expect(got.map((c) => c.psid)).toEqual(["PSID1", "PSID2"]);
    expect(got[0]).toEqual({ pageId: QC, psid: "PSID1", adId: "120200000000001", adTitle: "Hiko Deluxe Dec", at: new Date(1764800000000).toISOString() });
    expect(JSON.stringify(got)).not.toContain("hi\"");
    expect(adChatsFrom({ object: "instagram", entry: [] })).toEqual([]);
    expect(adChatsFrom(null)).toEqual([]);
  });
});
