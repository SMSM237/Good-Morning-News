export type MobilityKind = "parking" | "fuel" | "charging";
export type FuelType = "B027" | "D047" | "B034" | "K015";
export type ParkingMode = "free" | "cheap" | "distance";

export type LocationSample = { lat: number; lng: number; at?: number };

const fuelTypes = new Set<FuelType>(["B027", "D047", "B034", "K015"]);
const parkingModes = new Set<ParkingMode>(["free", "cheap", "distance"]);

export function distanceMeters(a: LocationSample, b: LocationSample) {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const lat1 = radians(a.lat);
  const lat2 = radians(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function shouldRefreshLocation(
  previous: Required<LocationSample> | null,
  next: Required<LocationSample>,
  minimumDistance = 200,
  minimumIntervalMs = 30_000,
) {
  if (!previous) return true;
  return next.at - previous.at >= minimumIntervalMs && distanceMeters(previous, next) >= minimumDistance;
}

export function shouldRetryMobilityResponse(status: number, attempt: number) {
  return attempt === 0 && status >= 500 && status <= 599;
}

export async function retryTransient<T>(work: (attempt: number) => Promise<T>, attempts = 2, delayMs = 350): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await work(attempt);
    } catch (error) {
      lastError = error;
      if (attempt + 1 < attempts && delayMs > 0) await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

export function parseMobilityRequest(value: unknown): {
  kind: MobilityKind;
  lat: number;
  lng: number;
  fuelType: FuelType;
  place: string;
  parkingMode: ParkingMode;
} {
  if (!value || typeof value !== "object") throw new Error("invalid-request");
  const raw = value as Record<string, unknown>;
  const kind = raw.kind;
  const lat = raw.lat;
  const lng = raw.lng;
  const place = typeof raw.place === "string" ? raw.place.trim() : "";
  const fuelType = (typeof raw.fuelType === "string" ? raw.fuelType : "B027") as FuelType;
  const parkingMode = (typeof raw.parkingMode === "string" ? raw.parkingMode : "cheap") as ParkingMode;
  if (kind !== "parking" && kind !== "fuel" && kind !== "charging") throw new Error("invalid-kind");
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < 32 || lat > 39.5 || lng < 123 || lng > 132) throw new Error("invalid-location");
  if (place.length > 120 || /[\u0000-\u001f]/u.test(place)) throw new Error("invalid-place");
  if (!fuelTypes.has(fuelType)) throw new Error("invalid-fuel");
  if (!parkingModes.has(parkingMode)) throw new Error("invalid-parking-mode");
  if ((kind === "parking" || kind === "charging") && !place) throw new Error("place-required");
  return { kind, lat, lng, fuelType, place, parkingMode };
}

export type ParkingItem = {
  name: string;
  category?: string;
  address?: string;
  distance?: string;
  fee?: string;
  capacity?: number;
  available?: number;
  phone?: string;
  lat?: number;
  lng?: number;
  providerFree?: boolean;
};

export function parkingFeeLines(item: Pick<ParkingItem, "available" | "capacity" | "fee" | "providerFree">) {
  const lines: string[] = [];
  if (typeof item.available === "number") lines.push(`${item.available}/${typeof item.capacity === "number" ? item.capacity : "?"}면 가능`);
  if (item.providerFree) {
    lines.push("MCP 무료 분류");
  } else if (item.fee) {
    const match = /^([\d,]+)\s*\(기본\s*(\d+)분\)/u.exec(item.fee);
    if (match && Number(match[1].replaceAll(",", "")) > 0) lines.push(`기본 ${match[2]}분 ${Number(match[1].replaceAll(",", "")).toLocaleString("ko-KR")}원`);
    else if (!match && !/^0(?:\D|$)/u.test(item.fee.trim())) lines.push(item.fee);
  }
  return lines.length ? lines : ["요금 정보 없음"];
}

export function naverPlaceSearchUrl(name: string, address = "") {
  return `https://map.naver.com/p/search/${encodeURIComponent([name, address].filter(Boolean).join(" "))}`;
}

export function parseParkingMcpText(text: string): ParkingItem[] {
  return text.split(/\n(?=📍 )/u).filter(block => block.trimStart().startsWith("📍 ")).map(block => {
    const first = /^📍\s+(.+?)(?:\s+\((공영|민영)\))?\s*$/mu.exec(block);
    if (!first) return null;
    const field = (name: string) => new RegExp(`^\\s*${name}:\\s*(.+)$`, "mu").exec(block)?.[1]?.trim();
    const map = /https?:\/\/map\.kakao\.com\/link\/map\/[^\s,]+,(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/u.exec(block);
    const realtime = /실시간:\s*(\d+)\/(\d+)면\s*가능/u.exec(block);
    const capacity = Number(field("주차면")?.replace(/면.*$/u, ""));
    return {
      name: first[1].trim(),
      ...(first[2] ? { category: first[2] } : {}),
      ...(field("주소") ? { address: field("주소") } : {}),
      ...(field("거리") ? { distance: field("거리") } : {}),
      ...(field("요금") ? { fee: field("요금") } : {}),
      ...(Number.isFinite(capacity) ? { capacity } : {}),
      ...(realtime ? { available: Number(realtime[1]), capacity: Number(realtime[2]) } : {}),
      ...(field("전화") ? { phone: field("전화") } : {}),
      ...(map ? { lat: Number(map[1]), lng: Number(map[2]) } : {}),
    } satisfies ParkingItem;
  }).filter((item): item is ParkingItem => item !== null);
}

export type EvItem = {
  name: string;
  distance: string;
  charger: string;
  status: string;
  chargerCount?: number;
  availableCount?: number;
};

function evStationKey(name: string) {
  return name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("ko-KR");
}

function evDistanceMeters(distance: string) {
  const value = Number.parseFloat(distance.replaceAll(",", ""));
  if (!Number.isFinite(value)) return Number.POSITIVE_INFINITY;
  return /km\b/iu.test(distance) ? value * 1_000 : value;
}

function groupEvChargers(rows: EvItem[]): EvItem[] {
  const stations = new Map<string, EvItem[]>();
  for (const row of rows) {
    const key = evStationKey(row.name);
    const station = stations.get(key);
    if (station) station.push(row);
    else stations.set(key, [row]);
  }

  return [...stations.values()].map(chargers => {
    if (chargers.length === 1) return chargers[0];
    const nearest = chargers.reduce((best, item) => evDistanceMeters(item.distance) < evDistanceMeters(best.distance) ? item : best);
    const availableCount = chargers.filter(item => /충전\s*대기|충전\s*가능|사용\s*가능/u.test(item.status)).length;
    const allUnknown = chargers.every(item => /상태\s*미확인|정보\s*없음/u.test(item.status));
    return {
      name: chargers[0].name,
      distance: nearest.distance,
      charger: [...new Set(chargers.map(item => item.charger))].join(" · "),
      status: allUnknown ? `총 ${chargers.length}기 · 상태 미확인` : `사용 가능 ${availableCount}기 / 총 ${chargers.length}기`,
      chargerCount: chargers.length,
      availableCount,
    };
  });
}

export function parseEvMcpText(text: string): { updatedAgo?: string; items: EvItem[] } {
  const rawUpdatedAgo = /EV 충전 상태:\s*(.+?)\s*갱신/u.exec(text)?.[1]?.trim();
  const minuteAge = rawUpdatedAgo ? /([\d,]+)분/u.exec(rawUpdatedAgo) : null;
  const updatedAgo = minuteAge && Number(minuteAge[1].replaceAll(",", "")) > 1_440 ? undefined : rawUpdatedAgo;
  const rows: EvItem[] = [];
  for (const line of text.split(/\r?\n/u)) {
    const match = /^\s*·\s+(.+?)\s+\(([^)]+)\)\s+(.+?)\s+—\s+(.+)$/u.exec(line);
    if (match) rows.push({ name: match[1].trim(), distance: match[2].trim(), charger: match[3].trim(), status: match[4].trim() });
  }
  return { ...(updatedAgo ? { updatedAgo } : {}), items: groupEvChargers(rows) };
}

const brands: Record<string, string> = {
  SKE: "SK에너지", GSC: "GS칼텍스", HDO: "HD현대오일뱅크", SOL: "S-OIL",
  RTE: "알뜰주유소", RTX: "고속도로알뜰", NHO: "농협알뜰", ETC: "자가상표",
  E1G: "E1", SKG: "SK가스",
};

export type FuelStation = {
  id: string;
  name: string;
  price: number;
  distanceM: number;
  brand: string;
  katecX: number;
  katecY: number;
};

export function parseOpinetResponse(value: unknown): FuelStation[] {
  const rows = (value as { RESULT?: { OIL?: unknown } } | null)?.RESULT?.OIL;
  const list = Array.isArray(rows) ? rows : rows && typeof rows === "object" ? [rows] : [];
  return list.flatMap(raw => {
    if (!raw || typeof raw !== "object") return [];
    const row = raw as Record<string, unknown>;
    const price = Number(row.PRICE), distanceM = Number(row.DISTANCE), katecX = Number(row.GIS_X_COOR), katecY = Number(row.GIS_Y_COOR);
    if (typeof row.UNI_ID !== "string" || typeof row.OS_NM !== "string" || !(price > 0) || !Number.isFinite(distanceM) || !Number.isFinite(katecX) || !Number.isFinite(katecY)) return [];
    return [{ id: row.UNI_ID, name: row.OS_NM, price, distanceM, brand: brands[String(row.POLL_DIV_CO)] ?? "기타", katecX, katecY }];
  });
}
