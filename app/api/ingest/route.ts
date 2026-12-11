import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { ZodError } from "zod";

import {
  assessDigest,
  assertDigestDateWithinArchiveWindow,
  parseDigestPayload,
} from "@/lib/digest";
import { PayloadTooLargeError, readJsonBodyWithLimit } from "@/lib/request-body";
import { extractBearerToken, noIndexHeaders } from "@/lib/security";
import { supabasePublishableKey, supabaseUrl } from "@/lib/supabase-config";

export const runtime = "nodejs";

function koreaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function json(body: unknown, status: number) {
  return NextResponse.json(body, { status, headers: noIndexHeaders() });
}

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > 512_000) {
    return json({ ok: false, error: "요청 본문이 너무 큽니다." }, 413);
  }

  const ingestToken = extractBearerToken(request.headers.get("authorization"));
  if (!ingestToken) {
    return json({ ok: false, error: "수집 권한을 확인할 수 없습니다." }, 401);
  }

  try {
    const payload = parseDigestPayload(await readJsonBodyWithLimit(request, 512_000));
    assertDigestDateWithinArchiveWindow(payload.digestDate, koreaToday());
    const assessment = assessDigest(payload);
    const supabase = createClient(supabaseUrl, supabasePublishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const rpcName = assessment.status === "failed" ? "record_failed_digest" : "ingest_digest";
    const { data, error } = await supabase.rpc(rpcName, {
      p_token: ingestToken,
      p_payload: payload,
    });

    if (error) {
      console.error("Digest ingestion failed", error.code);
      const unauthorized = error.message.toLowerCase().includes("unauthorized");
      return json(
        {
          ok: false,
          error: unauthorized
            ? "수집 권한을 확인할 수 없습니다."
            : "뉴스 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.",
        },
        unauthorized ? 401 : 502,
      );
    }

    return json({ ok: true, assessment, digest: data }, 200);
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return json({ ok: false, error: error.message }, 413);
    }
    if (error instanceof ZodError || error instanceof SyntaxError || error instanceof Error) {
      return json(
        { ok: false, error: error instanceof SyntaxError ? "JSON 형식이 올바르지 않습니다." : error.message },
        400,
      );
    }
    return json({ ok: false, error: "알 수 없는 수집 오류가 발생했습니다." }, 500);
  }
}
