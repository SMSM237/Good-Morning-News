import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const external = vi.hoisted(() => ({ rpc: vi.fn(), news: vi.fn(), automotive: vi.fn(), send: vi.fn(), configure: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({
  from: (table: string) => { const query = { select: () => query, eq: () => query, not: () => query, maybeSingle: () => table === "digests" ? external.news() : external.automotive() }; return query; },
  rpc: external.rpc,
}) }));
vi.mock("web-push", () => ({ default: { setVapidDetails: external.configure, sendNotification: external.send } }));
import { POST } from "./route";
const request = (body: unknown, auth = "Bearer local-test-token") => new Request("https://example.test/api/push/send", { method: "POST", headers: { "content-type": "application/json", authorization: auth }, body: JSON.stringify(body) });
const testId = "9e3e80d9-95f0-4b0f-a789-6e33e53e5b7e";

describe("notification route boundary", () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-26T07:00:00+09:00"));
    vi.stubEnv("VAPID_PRIVATE_KEY", "private-test-fixture");
    external.news.mockResolvedValue({ data: { generated_at: "2026-10-25T21:40:00Z", status: "partial", article_count: 40 }, error: null });
    external.automotive.mockResolvedValue({ data: null, error: null });
    external.rpc.mockResolvedValue({ data: { active: 0, eligible: 0, accepted: 0, inflight: 0, unknown: 0, retryable: 0, claims: [] }, error: null });
    external.send.mockResolvedValue({ statusCode: 201 });
  });
  it("rejects missing authentication and untracked force requests", async () => {
    expect((await POST(request({ digestDate: "2026-10-26" }, ""))).status).toBe(401);
    expect((await POST(request({ digestDate: "2026-10-26", force: true }))).status).toBe(400);
  });
  it("refuses daily sends outside the morning recovery window", async () => {
    vi.setSystemTime(new Date("2026-10-26T15:00:00+09:00"));
    expect((await POST(request({ digestDate: "2026-10-26" }))).status).toBe(409);
  });
  it("does not claim success when there are no subscriptions", async () => {
    const response = await POST(request({ digestDate: "2026-10-26" }));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ ok: false, code: "NO_ACTIVE_TARGETS" });
  });
  it("does not send delay notices when the backend itself is unavailable", async () => {
    external.news.mockResolvedValue({ data: null, error: { code: "08006" } });
    const response = await POST(request({ digestDate: "2026-10-26" }));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ ok: false, code: "BACKEND_UNAVAILABLE" });
  });
  it("uses atomic claimed devices and persists acceptance, never exposing device data", async () => {
    external.rpc.mockImplementation(async (name: string) => name === "claim_daily_notifications" ? { data: { active: 1, eligible: 1, accepted: 0, unknown: 0, inflight: 1, retryable: 0, claims: [{ subscription_id: "device-a", claim_id: "claim-a", endpoint: "https://push.example.test/private", p256dh: "key", auth: "auth" }] }, error: null } : { data: true, error: null });
    const response = await POST(request({ digestDate: "2026-10-26" }));
    expect(response.status).toBe(200);
    const value = await response.json();
    expect(value).toMatchObject({ ok: true, accepted: 1, pushServiceAccepted: 1, notice: "ready" });
    expect(JSON.stringify(value)).not.toMatch(/private|device-a|claim-a/);
    const payload = JSON.parse(external.send.mock.calls[0][1]);
    expect(payload.body).toContain("뉴스 40건");
    expect(external.rpc.mock.calls.at(-1)?.[1]).toMatchObject({ p_state: "accepted", p_claim_id: "claim-a", p_purpose: "daily" });
  });
  it("uses separate idempotent test scope and labels the physical test payload", async () => {
    vi.setSystemTime(new Date("2026-10-26T15:00:00+09:00"));
    external.rpc.mockResolvedValue({ data: { active: 1, eligible: 1, accepted: 1, unknown: 0, inflight: 0, retryable: 0, claims: [] }, error: null });
    const response = await POST(request({ digestDate: "2026-10-26", force: true, testId }));
    expect(response.status).toBe(200);
    expect(external.rpc.mock.calls[0]?.[1]).toMatchObject({ p_purpose: `test:${testId}`, p_force: true });
  });
  it("returns unauthorized when the protected claim rejects the secret", async () => {
    external.rpc.mockResolvedValue({ data: null, error: { message: "unauthorized push operation" } });
    expect((await POST(request({ digestDate: "2026-10-26" }))).status).toBe(401);
  });
});
