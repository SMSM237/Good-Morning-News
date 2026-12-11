import proj4 from "proj4";
import type { FuelType, ParkingItem, ParkingMode } from "./mobility";

const katec = "+proj=tmerc +lat_0=38 +lon_0=128 +k=0.9999 +x_0=400000 +y_0=600000 +ellps=bessel +towgs84=-146.43,507.89,681.46 +units=m +no_defs";
const wgs84 = "+proj=longlat +datum=WGS84 +no_defs";

export function extractMcpText(value: unknown) {
  const content = (value as { content?: unknown } | null)?.content;
  if (!Array.isArray(content)) throw new Error("invalid-mcp-response");
  const text = content.flatMap(item => item && typeof item === "object" && (item as { type?: unknown }).type === "text" && typeof (item as { text?: unknown }).text === "string" ? [(item as { text: string }).text] : []).join("\n").trim();
  if (!text) throw new Error("empty-mcp-response");
  return text;
}

export function wgs84ToKatec(lat: number, lng: number) {
  const [x, y] = proj4(wgs84, katec, [lng, lat]);
  return { x, y };
}

export function katecToWgs84(x: number, y: number) {
  const [lng, lat] = proj4(katec, wgs84, [x, y]);
  return { lat, lng };
}

export function createOpinetUrl({ key, x, y, fuelType }: { key: string; x: number; y: number; fuelType: FuelType }) {
  const url = new URL("https://www.opinet.co.kr/api/aroundAll.do");
  url.search = new URLSearchParams({ certkey: key, out: "json", x: String(x), y: String(y), radius: "5000", prodcd: fuelType, sort: "1" }).toString();
  return url.toString();
}

export function parkingSearchCall(mode: ParkingMode, place: string): { name: string; arguments: Record<string, unknown> } {
  if (mode === "distance") {
    return { name: "search_parking_by_place", arguments: { place, radius_m: 3000, limit: 15, sort_by: "distance" } };
  }
  return {
    name: "search_smart_parking",
    arguments: {
      place,
      mode,
      radius_m: 3000,
      limit: 15,
      ...(mode === "cheap" ? { max_base_fee: 1500 } : {}),
    },
  };
}

export function mergeParkingItems(base: ParkingItem[], realtime: ParkingItem[]) {
  const key = (item: ParkingItem) => `${item.name.trim().toLowerCase()}|${item.address?.trim().toLowerCase() ?? ""}`;
  const merged = new Map(base.map(item => [key(item), item]));
  for (const item of realtime) merged.set(key(item), { ...(merged.get(key(item)) ?? {}), ...item });
  return [...merged.values()];
}
