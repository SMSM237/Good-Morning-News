import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { parseSupplementalFeed } from "@/lib/supplemental-feeds";
import { noIndexHeaders } from "@/lib/security";
import { supabasePublishableKey, supabaseUrl } from "@/lib/supabase-config";
import type { Feed } from "@/lib/briefing-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const client = createClient(supabaseUrl, supabasePublishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.from("latest_feeds").select("kind,generated_at,status,items").abortSignal(AbortSignal.timeout(15000));
    if (error) throw new Error("feed read failed");
    const feeds: Record<"automotive" | "shopping", Feed | null> = { automotive: null, shopping: null };
    const errors: Partial<Record<"automotive" | "shopping", string>> = {};
    for (const row of data ?? []) {
      if (row.kind !== "automotive" && row.kind !== "shopping") continue;
      const kind: "automotive" | "shopping" = row.kind;
      try { feeds[kind] = parseSupplementalFeed({ kind, generatedAt: row.generated_at, status: row.status, items: row.items }); }
      catch { errors[kind] = "해당 피드의 데이터를 확인하지 못했습니다."; }
    }
    return NextResponse.json({ ok: true, feeds, ...(Object.keys(errors).length ? { errors } : {}) }, { headers: noIndexHeaders() });
  } catch {
    return NextResponse.json({ ok: false, error: "추가 피드를 불러오지 못했습니다." }, { status: 502, headers: noIndexHeaders() });
  }
}
