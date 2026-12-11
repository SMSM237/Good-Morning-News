import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ parking: vi.fn(), charging: vi.fn(), fuel: vi.fn() }));
vi.mock("@/lib/mobility-server", () => ({ queryParking: mocks.parking, queryCharging: mocks.charging, queryFuel: mocks.fuel }));

import { POST } from "./route";

const request = (body: unknown) => new Request("https://example.test/api/mobility", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

describe("mobility route", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects invalid or oversized requests before upstream calls", async () => {
    expect((await POST(request({ kind: "parking", lat: 0, lng: 0 }))).status).toBe(400);
    expect((await POST(request({ blob: "x".repeat(20_000) }))).status).toBe(413);
    expect(mocks.parking).not.toHaveBeenCalled();
  });

  it("returns parking results without caching precise location", async () => {
    mocks.parking.mockResolvedValue({ items: [{ name: "시청주차장" }], realtimeAvailable: false });
    const response = await POST(request({ kind: "parking", lat: 37.5665, lng: 126.978, place: "서울특별시 중구 태평로1가", parkingMode: "free" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("private");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toMatchObject({ ok: true, kind: "parking", items: [{ name: "시청주차장" }] });
    expect(mocks.parking).toHaveBeenCalledWith("서울특별시 중구 태평로1가", "free");
  });

  it("routes fuel requests with the selected product code", async () => {
    mocks.fuel.mockResolvedValue([{ id: "A1", name: "주유소", price: 1699 }]);
    const response = await POST(request({ kind: "fuel", lat: 37.5665, lng: 126.978, fuelType: "D047" }));
    expect(response.status).toBe(200);
    expect(mocks.fuel).toHaveBeenCalledWith(37.5665, 126.978, "D047");
  });

  it("returns a safe upstream failure without provider details", async () => {
    mocks.charging.mockRejectedValue(new Error("provider-secret-detail"));
    const response = await POST(request({ kind: "charging", lat: 37.5665, lng: 126.978, place: "서울특별시 중구" }));
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ ok: false, error: "주변 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." });
  });
});
