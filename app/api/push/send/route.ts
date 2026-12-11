import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import webPush from "web-push";
import { z, ZodError } from "zod";
import { buildDailyNotice, dailyNotificationAllowed, deliverDailyClaims, type NotificationBatch } from "@/lib/daily-notification";
import { vapidPublicKey, vapidSubject } from "@/lib/push-config";
import { PayloadTooLargeError, readJsonBodyWithLimit } from "@/lib/request-body";
import { extractBearerToken, noIndexHeaders } from "@/lib/security";
import { supabasePublishableKey, supabaseUrl } from "@/lib/supabase-config";

export const runtime = "nodejs";
export const maxDuration = 60;
const requestSchema = z.object({ digestDate: z.iso.date(), force: z.boolean().optional().default(false), testId: z.uuid().optional() }).strict().refine(value => value.force === !!value.testId, "연결 테스트에는 고유 테스트 ID가 필요합니다.");
const batchSchema = z.object({ active: z.number().int().nonnegative(), eligible: z.number().int().nonnegative(), accepted: z.number().int().nonnegative(), unknown: z.number().int().nonnegative(), inflight: z.number().int().nonnegative(), retryable: z.number().int().nonnegative(), claims: z.array(z.object({ subscription_id: z.string(), claim_id: z.string(), endpoint: z.url(), p256dh: z.string(), auth: z.string() })).max(100) });
const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: noIndexHeaders() });

export async function POST(request: Request) {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token) return json({ ok: false, code: "UNAUTHORIZED", error: "푸시 발송 권한을 확인할 수 없습니다." }, 401);
  try {
    const input = requestSchema.parse(await readJsonBodyWithLimit(request, 4096));
    const now = new Date();
    if (!dailyNotificationAllowed(input.digestDate, now, input.force)) return json({ ok: false, code: "NOTIFICATION_WINDOW_CLOSED", error: "알림은 당일 오전 7시부터 정오까지 발송합니다." }, 409);
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    if (!privateKey) return json({ ok: false, code: "VAPID_UNAVAILABLE", error: "푸시 암호화 키가 설정되지 않았습니다." }, 503);
    const client = createClient(supabaseUrl, supabasePublishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(8000) }) },
    });
    const [news, automotive] = await Promise.all([
      client.from("digests").select("generated_at,status,article_count").eq("digest_date", input.digestDate).not("published_at", "is", null).maybeSingle(),
      client.from("latest_feeds").select("generated_at,status,items").eq("kind", "automotive").maybeSingle(),
    ]);
    if (news.error || automotive.error) return json({ ok: false, code: "BACKEND_UNAVAILABLE", error: "게시 상태를 확인하지 못해 알림을 보류했습니다." }, 502);
    const notice = buildDailyNotice(input.digestDate, {
      news: news.data ? { generatedAt: news.data.generated_at, count: news.data.article_count, status: news.data.status } : null,
      automotive: automotive.data ? { generatedAt: automotive.data.generated_at, count: Array.isArray(automotive.data.items) ? automotive.data.items.length : 0, status: automotive.data.status } : null,
    }, now, input.force);
    const purpose = input.force ? `test:${input.testId}` : "daily";
    const { data, error } = await client.rpc("claim_daily_notifications", { p_token: token, p_digest_date: input.digestDate, p_notice_kind: notice.kind, p_purpose: purpose, p_force: input.force });
    if (error) return json({ ok: false, code: error.message.toLowerCase().includes("unauthorized") ? "UNAUTHORIZED" : "CLAIM_UNAVAILABLE", error: "알림 발송 권한 또는 중복 방지 상태를 확인하지 못했습니다." }, error.message.toLowerCase().includes("unauthorized") ? 401 : 502);
    const parsed = batchSchema.safeParse(data);
    if (!parsed.success) return json({ ok: false, code: "INVALID_CLAIM_RESPONSE", error: "알림 대상 응답이 올바르지 않습니다." }, 502);
    webPush.setVapidDetails(vapidSubject, vapidPublicKey, privateKey);
    const result = await deliverDailyClaims(parsed.data as NotificationBatch, notice.payload,
      (claim, payload) => webPush.sendNotification({ endpoint: claim.endpoint, keys: { p256dh: claim.p256dh, auth: claim.auth } }, JSON.stringify(payload), { TTL: 43200, urgency: "normal", topic: payload.tag, timeout: 8000 }),
      async (claim, state, errorCode) => {
        const completed = await client.rpc("complete_daily_notification", { p_token: token, p_digest_date: input.digestDate, p_subscription_id: claim.subscription_id, p_purpose: purpose, p_claim_id: claim.claim_id, p_state: state, p_error_code: errorCode });
        if (completed.error || completed.data !== true) throw new Error("DELIVERY_RECEIPT_NOT_CONFIRMED");
      });
    return json({ ...result, notice: notice.kind, physicalDisplay: "unverified" }, result.ok ? 200 : ["NO_ACTIVE_TARGETS", "NO_ELIGIBLE_TARGETS", "IN_PROGRESS", "RETRY_PENDING"].includes(result.code) ? 409 : 502);
  } catch (error) {
    if (error instanceof PayloadTooLargeError) return json({ ok: false, code: "PAYLOAD_TOO_LARGE", error: "푸시 요청이 너무 큽니다." }, 413);
    if (error instanceof ZodError || error instanceof SyntaxError) return json({ ok: false, code: "INVALID_REQUEST", error: "푸시 요청 형식이 올바르지 않습니다." }, 400);
    return json({ ok: false, code: "NOTIFICATION_UNAVAILABLE", error: "푸시 발송 중 오류가 발생했습니다." }, 502);
  }
}
