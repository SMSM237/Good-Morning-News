export type EditionComponent = { generatedAt: string; count: number; status: string };
export type DailyNoticePayload = { title: string; body: string; url: string; tag: string };
export type ClaimedNotification = { subscription_id: string; claim_id: string; endpoint: string; p256dh: string; auth: string };
export type NotificationBatch = { active: number; eligible: number; accepted: number; unknown: number; inflight: number; retryable: number; claims: ClaimedNotification[] };
export type DeliveryState = "accepted" | "retryable" | "expired" | "unknown";

export function koreaDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function dailyNotificationAllowed(date: string, now: Date, test = false): boolean {
  if (koreaDate(now) !== date) return false;
  if (test) return true;
  const seconds = (now.valueOf() - Date.parse(`${date}T00:00:00+09:00`)) / 1000;
  return seconds >= 7 * 3600 && seconds <= 12 * 3600;
}

export function buildDailyNotice(date: string, components: { news: EditionComponent | null; automotive: EditionComponent | null }, now: Date, test = false): { kind: "ready" | "delay"; payload: DailyNoticePayload } {
  const valid = (part: EditionComponent | null) => !!part && Number.isSafeInteger(part.count) && part.count > 0 && ["complete", "partial", "ready"].includes(part.status) && Number.isFinite(Date.parse(part.generatedAt)) && Date.parse(part.generatedAt) <= now.valueOf() && koreaDate(new Date(part.generatedAt)) === date;
  const news = valid(components.news) ? components.news : null;
  const automotive = valid(components.automotive) ? components.automotive : null;
  const counts = [news ? `뉴스 ${news.count}건` : "", automotive ? `자동차 ${automotive.count}건` : ""].filter(Boolean);
  const kind = counts.length ? "ready" : "delay";
  const partial = news?.status === "partial" || automotive?.status === "partial";
  return { kind, payload: {
    title: test ? "오늘의 브리핑 · 연결 테스트" : "오늘의 브리핑",
    body: `${date.replaceAll("-", ".")} · ${kind === "ready" ? `${counts.join(" · ")}${partial ? " · 일부 수집" : ""}` : "오늘 소식 수집이 지연되고 있습니다. 준비되는 대로 앱에서 확인하실 수 있습니다."}`,
    url: "/",
    tag: `${test ? "briefing-test" : "briefing"}-${date}`,
  } };
}

/** Only HTTP acceptance is measured here, never physical device display. */
export async function deliverDailyClaims(batch: NotificationBatch, payload: DailyNoticePayload, send: (claim: ClaimedNotification, payload: DailyNoticePayload) => Promise<unknown>, complete: (claim: ClaimedNotification, state: DeliveryState, errorCode: string | null) => Promise<void>) {
  const result = { ok: false, code: "DELIVERY_INCOMPLETE", attempted: batch.claims.length, accepted: 0, pushServiceAccepted: 0, retryable: 0, expired: 0, unknown: batch.unknown, receiptErrors: 0, active: batch.active, eligible: batch.eligible, alreadyAccepted: batch.accepted };
  if (!batch.claims.length) {
    if (!batch.active) result.code = "NO_ACTIVE_TARGETS";
    else if (!batch.eligible) result.code = "NO_ELIGIBLE_TARGETS";
    else if (batch.unknown) result.code = "UNKNOWN_DELIVERY";
    else if (batch.accepted >= batch.eligible) { result.ok = true; result.code = "ALREADY_ACCEPTED"; }
    else if (batch.inflight) result.code = "IN_PROGRESS";
    else result.code = "RETRY_PENDING";
    return result;
  }
  // Bound parallel sends to avoid exhausting a free serverless invocation.
  for (let index = 0; index < batch.claims.length; index += 10) {
    await Promise.all(batch.claims.slice(index, index + 10).map(async claim => {
      let state: DeliveryState = "accepted";
      let errorCode: string | null = null;
      try { await send(claim, payload); result.pushServiceAccepted += 1; }
      catch (error) {
        const code = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 0;
        state = code === 404 || code === 410 ? "expired" : code === 429 || code >= 500 ? "retryable" : "unknown";
        errorCode = code ? `HTTP_${code}` : "AMBIGUOUS_TRANSPORT";
      }
      try { await complete(claim, state, errorCode); }
      catch {
        result.receiptErrors += 1;
        state = "unknown";
        try { await complete(claim, "unknown", "RECEIPT_WRITE_FAILED"); } catch { /* Stale in-flight claim is converted to unknown by the next server claim. */ }
      }
      result[state] += 1;
    }));
  }
  result.ok = result.accepted + batch.accepted >= batch.eligible && result.retryable === 0 && result.expired === 0 && result.unknown === 0 && result.receiptErrors === 0;
  result.code = result.ok ? "PUSH_SERVICE_ACCEPTED" : result.unknown ? "UNKNOWN_DELIVERY" : "DELIVERY_INCOMPLETE";
  return result;
}
