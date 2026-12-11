import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { parsePushSubscription } from "@/lib/push";
import { PayloadTooLargeError, readJsonBodyWithLimit } from "@/lib/request-body";
import { noIndexHeaders } from "@/lib/security";
import { supabasePublishableKey, supabaseUrl } from "@/lib/supabase-config";

export const runtime = "nodejs";

function json(body: unknown, status: number) {
  return NextResponse.json(body, { status, headers: noIndexHeaders() });
}

export async function POST(request: Request) {
  const requestUrl = new URL(request.url);
  if (request.headers.get("origin") !== requestUrl.origin) {
    return json({ ok: false, error: "같은 사이트에서만 알림을 등록할 수 있습니다." }, 403);
  }

  if (Number(request.headers.get("content-length") ?? "0") > 16_384) {
    return json({ ok: false, error: "알림 등록 정보가 너무 큽니다." }, 413);
  }

  const ingestToken = process.env.INGEST_TOKEN;
  if (!ingestToken) {
    return json({ ok: false, error: "알림 서버 설정이 아직 완료되지 않았습니다." }, 503);
  }

  try {
    const subscription = parsePushSubscription(await readJsonBodyWithLimit(request, 16_384));
    const supabase = createClient(supabaseUrl, supabasePublishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await supabase.rpc("register_push_subscription", {
      p_token: ingestToken,
      p_payload: subscription,
    });

    if (error) {
      console.error("Push subscription registration failed", error.code);
      return json({ ok: false, error: "알림 등록에 실패했습니다. 잠시 후 다시 시도해 주세요." }, 502);
    }

    return json({ ok: true }, 200);
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return json({ ok: false, error: "알림 등록 정보가 너무 큽니다." }, 413);
    }
    if (error instanceof ZodError || error instanceof SyntaxError) {
      return json({ ok: false, error: "알림 등록 정보가 올바르지 않습니다." }, 400);
    }
    console.error("Unexpected push subscription error");
    return json({ ok: false, error: "알림 등록 중 오류가 발생했습니다." }, 500);
  }
}
