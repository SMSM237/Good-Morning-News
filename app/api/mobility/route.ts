import { NextResponse } from "next/server";
import { PayloadTooLargeError, readJsonBodyWithLimit } from "@/lib/request-body";
import { parseMobilityRequest } from "@/lib/mobility";
import { queryCharging, queryFuel, queryParking } from "@/lib/mobility-server";
import { noIndexHeaders } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      return NextResponse.json({ ok: false, error: "JSON 요청만 사용할 수 있습니다." }, { status: 415, headers: noIndexHeaders() });
    }
    const input = parseMobilityRequest(await readJsonBodyWithLimit(request, 12_000));
    if (input.kind === "fuel") {
      return NextResponse.json({ ok: true, kind: input.kind, items: await queryFuel(input.lat, input.lng, input.fuelType) }, { headers: noIndexHeaders() });
    }
    if (input.kind === "parking") {
      return NextResponse.json({ ok: true, kind: input.kind, ...(await queryParking(input.place, input.parkingMode)) }, { headers: noIndexHeaders() });
    }
    return NextResponse.json({ ok: true, kind: input.kind, ...(await queryCharging(input.place)) }, { headers: noIndexHeaders() });
  } catch (error) {
    if (error instanceof PayloadTooLargeError) return NextResponse.json({ ok: false, error: "요청이 너무 큽니다." }, { status: 413, headers: noIndexHeaders() });
    if (error instanceof SyntaxError || error instanceof Error && /^(?:invalid-|place-required)/.test(error.message)) {
      return NextResponse.json({ ok: false, error: "위치 요청 형식을 확인해 주세요." }, { status: 400, headers: noIndexHeaders() });
    }
    return NextResponse.json({ ok: false, error: "주변 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." }, { status: 502, headers: noIndexHeaders() });
  }
}
