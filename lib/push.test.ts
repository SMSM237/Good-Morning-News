import { describe, expect, it } from "vitest";

import {
  buildDigestNotification,
  parsePushSubscription,
  urlBase64ToUint8Array,
} from "./push";

describe("parsePushSubscription", () => {
  it("accepts and normalizes a browser push subscription", () => {
    expect(
      parsePushSubscription({
        endpoint: "https://fcm.googleapis.com/fcm/send/example",
        expirationTime: null,
        keys: {
          p256dh: "BEl62iUYgUivxIkv69yViEuiBIa40HI0ciEHw3OekO0xNc5kr0lK5iWq7B6g6QbQczHhP18I0E6cCr25jRrSByQ",
          auth: "eQp9N8Q9r7wR2xYzAbCdEf",
        },
      }),
    ).toEqual({
      endpoint: "https://fcm.googleapis.com/fcm/send/example",
      p256dh: "BEl62iUYgUivxIkv69yViEuiBIa40HI0ciEHw3OekO0xNc5kr0lK5iWq7B6g6QbQczHhP18I0E6cCr25jRrSByQ",
      auth: "eQp9N8Q9r7wR2xYzAbCdEf",
    });
  });

  it("rejects a non-HTTPS endpoint", () => {
    expect(() =>
      parsePushSubscription({
        endpoint: "http://example.com/push",
        keys: { p256dh: "A".repeat(40), auth: "B".repeat(16) },
      }),
    ).toThrow();
  });
});

describe("buildDigestNotification", () => {
  it("builds a dated deep link and an idempotent notification tag", () => {
    expect(buildDigestNotification("2026-08-13", "complete", 80)).toEqual({
      title: "오늘의 뉴스 브리핑",
      body: "2026.08.13 · 오늘 브리핑이 준비되었습니다",
      url: "/digest/2026-08-13",
      tag: "digest-2026-08-13",
    });
  });

  it("does not describe a partial digest as complete", () => {
    expect(buildDigestNotification("2026-08-13", "partial", 24).body).toBe(
      "2026.08.13 · 일부 수집 24건",
    );
  });
});

describe("urlBase64ToUint8Array", () => {
  it("decodes a URL-safe VAPID public key", () => {
    expect(Array.from(urlBase64ToUint8Array("AQID-_8"))).toEqual([1, 2, 3, 251, 255]);
  });
});
