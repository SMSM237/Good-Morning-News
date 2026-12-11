import { describe, expect, it, vi } from "vitest";
import {
  distanceMeters,
  naverPlaceSearchUrl,
  parkingFeeLines,
  parseEvMcpText,
  parseMobilityRequest,
  parseOpinetResponse,
  parseParkingMcpText,
  retryTransient,
  shouldRetryMobilityResponse,
  shouldRefreshLocation,
} from "./mobility";

describe("Naver place links", () => {
  it("opens an exact station search using name and address", () => {
    expect(naverPlaceSearchUrl("시청주유소", "서울 중구 세종대로 1")).toBe(
      "https://map.naver.com/p/search/%EC%8B%9C%EC%B2%AD%EC%A3%BC%EC%9C%A0%EC%86%8C%20%EC%84%9C%EC%9A%B8%20%EC%A4%91%EA%B5%AC%20%EC%84%B8%EC%A2%85%EB%8C%80%EB%A1%9C%201",
    );
  });
});

describe("mobility location refresh", () => {
  it("refreshes only after both the movement and throttle thresholds", () => {
    const previous = { lat: 37.5665, lng: 126.978, at: 1_000 };
    expect(shouldRefreshLocation(previous, { lat: 37.5666, lng: 126.9781, at: 50_000 })).toBe(false);
    expect(shouldRefreshLocation(previous, { lat: 37.5687, lng: 126.978, at: 20_000 })).toBe(false);
    expect(shouldRefreshLocation(previous, { lat: 37.5687, lng: 126.978, at: 50_000 })).toBe(true);
    expect(distanceMeters(previous, { lat: 37.5687, lng: 126.978 })).toBeGreaterThan(200);
  });
});

describe("mobility transient retry", () => {
  it("retries one server failure but never client errors or repeated failures", () => {
    expect(shouldRetryMobilityResponse(502, 0)).toBe(true);
    expect(shouldRetryMobilityResponse(500, 1)).toBe(false);
    expect(shouldRetryMobilityResponse(400, 0)).toBe(false);
  });

  it("retries a transient prerequisite once and then returns its value", async () => {
    const work = vi.fn().mockRejectedValueOnce(new Error("temporary")).mockResolvedValue("서울특별시 중구");
    await expect(retryTransient(work, 2, 0)).resolves.toBe("서울특별시 중구");
    expect(work).toHaveBeenCalledTimes(2);
  });
});

describe("mobility request validation", () => {
  it("accepts Korea-area coordinates and known modes", () => {
    expect(parseMobilityRequest({ kind: "fuel", lat: 37.5665, lng: 126.978, fuelType: "B027" })).toEqual({
      kind: "fuel", lat: 37.5665, lng: 126.978, fuelType: "B027", place: "", parkingMode: "cheap",
    });
    expect(parseMobilityRequest({ kind: "parking", lat: 37.5665, lng: 126.978, place: "서울", parkingMode: "free" }).parkingMode).toBe("free");
    expect(parseMobilityRequest({ kind: "parking", lat: 37.5665, lng: 126.978, place: "서울", parkingMode: "distance" }).parkingMode).toBe("distance");
  });

  it("rejects unknown modes, oversized places, and coordinates outside Korea", () => {
    expect(() => parseMobilityRequest({ kind: "other", lat: 37.5, lng: 127 })).toThrow();
    expect(() => parseMobilityRequest({ kind: "parking", lat: 0, lng: 0, place: "서울" })).toThrow();
    expect(() => parseMobilityRequest({ kind: "parking", lat: 37.5, lng: 127, place: "가".repeat(121) })).toThrow();
    expect(() => parseMobilityRequest({ kind: "parking", lat: 37.5, lng: 127, place: "서울", parkingMode: "unknown" })).toThrow();
  });
});

describe("parking fee presentation", () => {
  it("keeps availability and known source fee visible together", () => {
    expect(parkingFeeLines({ available: 3, capacity: 20, fee: "500 (기본 10분)" })).toEqual([
      "3/20면 가능",
      "기본 10분 500원",
    ]);
  });

  it("labels provider-free results without guessing from a zero fee", () => {
    expect(parkingFeeLines({ fee: "0 (기본 5분)" })).toEqual(["요금 정보 없음"]);
    expect(parkingFeeLines({ fee: "0 (기본 5분)", providerFree: true })).toEqual(["MCP 무료 분류"]);
  });
});

describe("parking MCP parser", () => {
  it("parses locations, fees, realtime spaces, and coordinates without calling zero-fee parking free", () => {
    const text = `📍 세종로 (공영)\n   주소: 서울특별시 종로구 세종로 80-1(지하)\n   거리: 769m\n   요금: 0 (기본 5분)\n   주차면: 1260면\n   🟢 실시간: 533/1260면 가능\n   전화: 02-2290-6567\n   🗺️ https://map.kakao.com/link/map/test,37.573403,126.97596`;
    expect(parseParkingMcpText(text)).toEqual([{ name: "세종로", category: "공영", address: "서울특별시 종로구 세종로 80-1(지하)", distance: "769m", fee: "0 (기본 5분)", capacity: 1260, available: 533, phone: "02-2290-6567", lat: 37.573403, lng: 126.97596 }]);
  });
});

describe("EV MCP parser", () => {
  it("parses charger rows and freshness warning", () => {
    const text = `⚡ '서울특별시청' 근처 EV 충전기\nℹ️ EV 충전 상태: 약 7분 전 갱신\n  · 서울시청 (92m) DC차데모+DC콤보+AC3상 — 충전대기`;
    expect(parseEvMcpText(text)).toEqual({ updatedAgo: "약 7분 전", items: [{ name: "서울시청", distance: "92m", charger: "DC차데모+DC콤보+AC3상", status: "충전대기" }] });
  });

  it("does not present implausibly stale provider timestamps as current", () => {
    const text = `ℹ️ EV 충전 상태: 약 41750분 전 갱신\n  · 서울시청 (92m) 급속 — 충전대기`;
    expect(parseEvMcpText(text)).toEqual({ items: [{ name: "서울시청", distance: "92m", charger: "급속", status: "충전대기" }] });
  });

  it("groups multiple chargers at the same station into one result", () => {
    const text = `  · 서울시 본관청사 (92m) DC콤보 — 충전대기
  · 서울시 본관청사 (92m) DC콤보 — 충전중
  · 서울시 본관청사 (92m) 완속 AC — 상태미확인
  · 한국프레스센터 (95m) 완속 AC — 충전대기`;
    expect(parseEvMcpText(text)).toEqual({ items: [
      { name: "서울시 본관청사", distance: "92m", charger: "DC콤보 · 완속 AC", status: "사용 가능 1기 / 총 3기", chargerCount: 3, availableCount: 1 },
      { name: "한국프레스센터", distance: "95m", charger: "완속 AC", status: "충전대기" },
    ] });
  });
});

describe("Opinet parser", () => {
  it("normalizes the official JSON response and excludes invalid prices", () => {
    const body = { RESULT: { OIL: [
      { UNI_ID: "A1", OS_NM: "시청주유소", PRICE: "1699", DISTANCE: "480.2", POLL_DIV_CO: "SKE", GIS_X_COOR: "312345.1", GIS_Y_COOR: "551234.2" },
      { UNI_ID: "A2", OS_NM: "가격없음", PRICE: "0", DISTANCE: "20", POLL_DIV_CO: "ETC", GIS_X_COOR: "0", GIS_Y_COOR: "0" },
    ] } };
    expect(parseOpinetResponse(body)).toEqual([{ id: "A1", name: "시청주유소", price: 1699, distanceM: 480.2, brand: "SK에너지", katecX: 312345.1, katecY: 551234.2 }]);
  });
});
