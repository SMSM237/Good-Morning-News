import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { parseSupplementalFeed } from "@/lib/supplemental-feeds";
import { extractBearerToken, noIndexHeaders } from "@/lib/security";
import { readJsonBodyWithLimit, PayloadTooLargeError } from "@/lib/request-body";
import { supabasePublishableKey, supabaseUrl } from "@/lib/supabase-config";

export const runtime = "nodejs";
const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: noIndexHeaders() });
export async function POST(request: Request) {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token) return json({ ok: false, error: "수집 권한이 필요합니다." }, 401);
  let payload;
  try { payload = parseSupplementalFeed(await readJsonBodyWithLimit(request, 2_000_000)); }
  catch (error) { return json({ ok: false, error: "피드 요청이 올바르지 않습니다." }, error instanceof PayloadTooLargeError ? 413 : 400); }
  try {
    const client = createClient(supabaseUrl, supabasePublishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.rpc("ingest_supplemental_feed", { p_token: token, p_payload: payload }).abortSignal(AbortSignal.timeout(15000));
    if (error) return json({ ok: false, error: "피드 저장이 거부되었습니다." }, error.message.toLowerCase().includes("unauthorized") ? 401 : error.message.includes("stale") ? 409 : 502);
    return json({ ok: true, feed: data }, 200);
  } catch { return json({ ok: false, error: "피드를 저장하지 못했습니다." }, 502); }
}
