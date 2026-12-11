import { describe, expect, it } from "vitest";
import {
  createOpinetUrl,
  extractMcpText,
  katecToWgs84,
  mergeParkingItems,
  parkingSearchCall,
  wgs84ToKatec,
} from "./mobility-server-pure";

describe("mobility server helpers", () => {
  it("extracts only text content from an MCP result", () => {
    expect(extractMcpText({ content: [{ type: "text", text: "첫 줄" }, { type: "image", data: "x" }, { type: "text", text: "둘째 줄" }] })).toBe("첫 줄\n둘째 줄");
    expect(() => extractMcpText({ content: [] })).toThrow();
  });

  it("builds the official Opinet nearby request without exceeding the agreed radius", () => {
    const url = new URL(createOpinetUrl({ key: "secret", x: 314681.8, y: 544837, fuelType: "D047" }));
    expect(url.origin + url.pathname).toBe("https://www.opinet.co.kr/api/aroundAll.do");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ out: "json", x: "314681.8", y: "544837", radius: "5000", sort: "1", prodcd: "D047", certkey: "secret" });
  });

  it("round-trips WGS84 and KATEC coordinates closely enough for nearby search", () => {
    const katec = wgs84ToKatec(37.5665, 126.978);
    const point = katecToWgs84(katec.x, katec.y);
    expect(point.lat).toBeCloseTo(37.5665, 4);
    expect(point.lng).toBeCloseTo(126.978, 4);
  });

  it("prefers realtime parking data when the same location appears twice", () => {
    const base = [{ name: "세종로", address: "서울 종로구", fee: "430 (기본 5분)", distance: "770m" }];
    const live = [{ name: "세종로", address: "서울 종로구", available: 533, capacity: 1260, lat: 37.57, lng: 126.97 }];
    expect(mergeParkingItems(base, live)).toEqual([{ name: "세종로", address: "서울 종로구", fee: "430 (기본 5분)", distance: "770m", available: 533, capacity: 1260, lat: 37.57, lng: 126.97 }]);
  });

  it("maps each parking filter to the provider search that implements it", () => {
    expect(parkingSearchCall("free", "서울특별시 중구")).toEqual({
      name: "search_smart_parking",
      arguments: { place: "서울특별시 중구", mode: "free", radius_m: 3000, limit: 15 },
    });
    expect(parkingSearchCall("cheap", "서울특별시 중구")).toEqual({
      name: "search_smart_parking",
      arguments: { place: "서울특별시 중구", mode: "cheap", radius_m: 3000, limit: 15, max_base_fee: 1500 },
    });
    expect(parkingSearchCall("distance", "서울특별시 중구")).toEqual({
      name: "search_parking_by_place",
      arguments: { place: "서울특별시 중구", radius_m: 3000, limit: 15, sort_by: "distance" },
    });
  });
});
