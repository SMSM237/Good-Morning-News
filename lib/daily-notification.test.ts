import { describe, expect, it } from "vitest";
import { buildDailyNotice, dailyNotificationAllowed, deliverDailyClaims, type ClaimedNotification, type NotificationBatch } from "./daily-notification";

const date = "2026-10-26";
const now = new Date("2026-10-26T07:00:00+09:00");
const claim = (id: string): ClaimedNotification => ({ subscription_id: id, claim_id: `claim-${id}`, endpoint: `https://push.example.test/${id}`, p256dh: "key", auth: "auth" });
const batch = (claims: ClaimedNotification[], extra: Partial<NotificationBatch> = {}): NotificationBatch => ({ active: claims.length, eligible: claims.length, accepted: 0, unknown: 0, inflight: claims.length, retryable: 0, claims, ...extra });
const ready = () => buildDailyNotice(date, { news: { generatedAt: "2026-10-26T06:45:00+09:00", count: 43, status: "partial" }, automotive: null }, now);

describe("daily readiness and truthfulness", () => {
  it("uses actual partial news without waiting for automotive or shopping", () => {
    const notice = ready();
    expect(notice.kind).toBe("ready");
    expect(notice.payload.body).toContain("뉴스 43건");
    expect(notice.payload.body).toContain("일부 수집");
    expect(notice.payload.url).toBe("/");
  });
  it("can send automotive-only notice without claiming news is updated", () => {
    const notice = buildDailyNotice(date, { news: null, automotive: { generatedAt: "2026-10-26T06:40:00+09:00", count: 12, status: "partial" } }, now);
    expect(notice.kind).toBe("ready");
    expect(notice.payload.body).toContain("자동차 12건");
    expect(notice.payload.body).not.toContain("뉴스");
  });
  it("ignores stale and future components and sends a truthful delay notice", () => {
    const notice = buildDailyNotice(date, { news: { generatedAt: "2026-10-25T06:40:00+09:00", count: 80, status: "complete" }, automotive: { generatedAt: "2026-10-26T08:00:00+09:00", count: 10, status: "ready" } }, now);
    expect(notice.kind).toBe("delay");
    expect(notice.payload.body).toContain("수집이 지연");
    expect(notice.payload.body).not.toContain("준비되었습니다");
    expect(notice.payload.tag).toBe(ready().payload.tag);
  });
  it("never treats zero, malformed or negative counts as a ready edition", () => {
    for (const count of [0, -1, NaN, 1.5]) expect(buildDailyNotice(date, { news: { generatedAt: "2026-10-26T06:40:00+09:00", count, status: "complete" }, automotive: null }, now).kind).toBe("delay");
  });
  it("clearly labels one-off connection tests", () => {
    expect(buildDailyNotice(date, { news: null, automotive: null }, now, true).payload.title).toContain("연결 테스트");
  });
  it("allows only current KST date in the 07:00 through noon window", () => {
    expect(dailyNotificationAllowed(date, new Date("2026-10-26T06:59:59+09:00"))).toBe(false);
    expect(dailyNotificationAllowed(date, now)).toBe(true);
    expect(dailyNotificationAllowed(date, new Date("2026-10-26T12:00:00+09:00"))).toBe(true);
    expect(dailyNotificationAllowed(date, new Date("2026-10-26T12:00:01+09:00"))).toBe(false);
    expect(dailyNotificationAllowed("2026-10-25", now, true)).toBe(false);
    expect(dailyNotificationAllowed(date, new Date("2026-10-26T15:00:00+09:00"), true)).toBe(true);
  });
});

describe("per-device notification receipts", () => {
  it("reports no active targets as non-success instead of sent", async () => {
    const result = await deliverDailyClaims(batch([]), ready().payload, async () => { throw new Error("must not send"); }, async () => {});
    expect(result).toMatchObject({ ok: false, code: "NO_ACTIVE_TARGETS", attempted: 0, accepted: 0 });
  });
  it("distinguishes already accepted from eligible devices still in flight", async () => {
    expect(await deliverDailyClaims(batch([], { active: 2, eligible: 2, accepted: 2 }), ready().payload, async () => {}, async () => {})).toMatchObject({ ok: true, code: "ALREADY_ACCEPTED" });
    expect(await deliverDailyClaims(batch([], { active: 2, eligible: 2, inflight: 2 }), ready().payload, async () => {}, async () => {})).toMatchObject({ ok: false, code: "IN_PROGRESS" });
  });
  it("preserves successful devices while a known transient rejection is retryable", async () => {
    const saved: string[] = [];
    const result = await deliverDailyClaims(batch([claim("a"), claim("b")]), ready().payload, async c => { if (c.subscription_id === "b") throw { statusCode: 503 }; }, async (c, state) => { saved.push(`${c.subscription_id}:${state}`); });
    expect(saved.sort()).toEqual(["a:accepted", "b:retryable"]);
    expect(result).toMatchObject({ ok: false, accepted: 1, retryable: 1, unknown: 0, attempted: 2 });
  });
  it("marks 404/410 subscriptions expired without retrying", async () => {
    const states: string[] = [];
    const result = await deliverDailyClaims(batch([claim("a"), claim("b")]), ready().payload, async c => { throw { statusCode: c.subscription_id === "a" ? 404 : 410 }; }, async (_, state) => { states.push(state); });
    expect(states).toEqual(["expired", "expired"]);
    expect(result).toMatchObject({ ok: false, expired: 2, retryable: 0 });
  });
  it("does not blindly retry an ambiguous socket timeout", async () => {
    const states: string[] = [];
    const result = await deliverDailyClaims(batch([claim("a")]), ready().payload, async () => { throw new Error("ETIMEDOUT"); }, async (_, state) => { states.push(state); });
    expect(states).toEqual(["unknown"]);
    expect(result).toMatchObject({ ok: false, unknown: 1, accepted: 0 });
  });
  it("cannot claim success when push acceptance cannot be persisted", async () => {
    const states: string[] = [];
    const result = await deliverDailyClaims(batch([claim("a")]), ready().payload, async () => {}, async (_, state) => { states.push(state); if (state === "accepted") throw new Error("DB unavailable"); });
    expect(states).toEqual(["accepted", "unknown"]);
    expect(result).toMatchObject({ ok: false, accepted: 0, pushServiceAccepted: 1, unknown: 1 });
  });
  it("keeps unknown state explicit even when its persistence also fails", async () => {
    const result = await deliverDailyClaims(batch([claim("a")]), ready().payload, async () => {}, async () => { throw new Error("DB unavailable"); });
    expect(result).toMatchObject({ ok: false, unknown: 1, receiptErrors: 1 });
  });
  it("does not leak subscription endpoints or raw provider errors in results", async () => {
    const result = await deliverDailyClaims(batch([claim("private-device")]), ready().payload, async () => { throw new Error("provider-secret-token"); }, async () => {});
    expect(JSON.stringify(result)).not.toMatch(/push\.example|private-device|provider-secret/);
  });
});
