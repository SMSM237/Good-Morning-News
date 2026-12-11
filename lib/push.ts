import { z } from "zod";

const base64Url = z.string().min(16).max(256).regex(/^[A-Za-z0-9_-]+$/);

const pushSubscriptionSchema = z.object({
  endpoint: z
    .url()
    .max(2048)
    .refine((value) => value.startsWith("https://"), "푸시 주소는 HTTPS여야 합니다."),
  keys: z.object({
    p256dh: base64Url,
    auth: base64Url,
  }),
});

export type StoredPushSubscription = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

export type DigestStatus = "complete" | "partial" | "failed";

export function parsePushSubscription(value: unknown): StoredPushSubscription {
  const parsed = pushSubscriptionSchema.parse(value);
  return {
    endpoint: parsed.endpoint,
    p256dh: parsed.keys.p256dh,
    auth: parsed.keys.auth,
  };
}

export function buildDigestNotification(
  digestDate: string,
  status: DigestStatus,
  articleCount: number,
) {
  const dottedDate = digestDate.replaceAll("-", ".");
  const state =
    status === "complete"
      ? "오늘 브리핑이 준비되었습니다"
      : status === "partial"
        ? `일부 수집 ${articleCount}건`
        : "뉴스 수집 실패";

  return {
    title: "오늘의 뉴스 브리핑",
    body: `${dottedDate} · ${state}`,
    url: `/digest/${digestDate}`,
    tag: `digest-${digestDate}`,
  };
}

export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const decoded = atob((value + padding).replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = new Uint8Array(new ArrayBuffer(decoded.length));
  for (let index = 0; index < decoded.length; index += 1) {
    bytes[index] = decoded.charCodeAt(index);
  }
  return bytes;
}
