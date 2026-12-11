"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { naverPlaceSearchUrl, parkingFeeLines, retryTransient, shouldRefreshLocation, shouldRetryMobilityResponse, type FuelType, type MobilityKind, type ParkingMode } from "@/lib/mobility";
import { vehicleEcoOptions, type VehicleEcoType } from "@/lib/browser-state";
import {
  inspectLocationPermission,
  requestCurrentLocation,
  type LocationPermissionState,
} from "@/lib/location-permission";

type Coordinates = { lat: number; lng: number; at: number; accuracy: number };
type MobilityResponse = { ok: boolean; kind?: MobilityKind; items?: Array<Record<string, unknown>>; realtimeAvailable?: boolean; updatedAgo?: string; error?: string };

type NaverMapInstance = { setCenter(point: unknown): void; setZoom(zoom: number): void; fitBounds(bounds: unknown[], options?: Record<string, number>): void };
type NaverMarkerInstance = { setMap(map: NaverMapInstance | null): void };
type NaverMaps = {
  LatLng: new (lat: number, lng: number) => unknown;
  Map: new (node: HTMLElement, options: Record<string, unknown>) => NaverMapInstance;
  Marker: new (options: Record<string, unknown>) => NaverMarkerInstance;
  Event: {
    trigger(target: NaverMapInstance, name: string): void;
    addListener(target: NaverMapInstance | NaverMarkerInstance, name: string, handler: () => void): unknown;
    removeListener(listener: unknown): void;
  };
  Service: {
    Status: { OK: string };
    OrderType: { ROAD_ADDR: string; ADDR: string };
    reverseGeocode(options: Record<string, unknown>, callback: (status: string, response: { v2?: { address?: { roadAddress?: string; jibunAddress?: string } } }) => void): void;
  };
};

declare global {
  interface Window {
    naver?: { maps: NaverMaps };
    navermap_authFailure?: () => void;
  }
}

let naverLoader: Promise<NaverMaps> | null = null;
function loadNaverMaps(clientId: string) {
  if (window.naver?.maps) return Promise.resolve(window.naver.maps);
  if (!clientId) return Promise.reject(new Error("map-not-configured"));
  if (naverLoader) return naverLoader;
  naverLoader = new Promise((resolve, reject) => {
    const existing = document.getElementById("naver-map-sdk") as HTMLScriptElement | null;
    const script = existing ?? document.createElement("script");
    const timeout = window.setTimeout(() => reject(new Error("map-timeout")), 12_000);
    const finish = () => {
      window.clearTimeout(timeout);
      window.naver?.maps ? resolve(window.naver.maps) : reject(new Error("map-unavailable"));
    };
    window.navermap_authFailure = () => {
      window.clearTimeout(timeout);
      reject(new Error("map-auth-failed"));
    };
    if (existing) {
      existing.addEventListener("load", finish, { once: true });
      existing.addEventListener("error", () => reject(new Error("map-load-failed")), { once: true });
      return;
    }
    script.id = "naver-map-sdk";
    script.async = true;
    script.src = `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${encodeURIComponent(clientId)}&submodules=geocoder`;
    script.addEventListener("load", finish, { once: true });
    script.addEventListener("error", () => reject(new Error("map-load-failed")), { once: true });
    document.head.appendChild(script);
  });
  return naverLoader;
}

function reverseAddress(maps: NaverMaps, coords: Coordinates) {
  return new Promise<string>((resolve, reject) => {
    maps.Service.reverseGeocode({
      coords: new maps.LatLng(coords.lat, coords.lng),
      orders: `${maps.Service.OrderType.ROAD_ADDR},${maps.Service.OrderType.ADDR}`,
    }, (status, response) => {
      if (status !== maps.Service.Status.OK) return reject(new Error("reverse-geocode-failed"));
      const address = response.v2?.address?.roadAddress || response.v2?.address?.jibunAddress;
      address ? resolve(address) : reject(new Error("address-empty"));
    });
  });
}

const fuelLabels: Record<FuelType, string> = { B027: "휘발유", D047: "경유", B034: "고급유", K015: "LPG" };
const kindLabels: Record<MobilityKind, string> = { parking: "주차", fuel: "주유", charging: "충전" };
const parkingLabels: Record<ParkingMode, string> = { free: "무료 우선", cheap: "요금 우선", distance: "거리 우선" };

function asString(value: unknown) { return typeof value === "string" ? value : ""; }
function asNumber(value: unknown) { return typeof value === "number" && Number.isFinite(value) ? value : null; }

export function MobilityPanel({ mapClientId, vehicleEcoType }: { mapClientId: string; vehicleEcoType: VehicleEcoType }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<MobilityKind>("parking");
  const [parkingMode, setParkingMode] = useState<ParkingMode>("cheap");
  const [fuelType, setFuelType] = useState<FuelType>("B027");
  const [coords, setCoords] = useState<Coordinates | null>(null);
  const [place, setPlace] = useState("");
  const [state, setState] = useState<"idle" | "locating" | "loading" | "ready" | "error">("idle");
  const [locationPermission, setLocationPermission] = useState<LocationPermissionState | "checking" | "requesting">("checking");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<MobilityResponse | null>(null);
  const [watchGeneration, setWatchGeneration] = useState(0);
  const lastAccepted = useRef<Coordinates | null>(null);
  const lastGeocoded = useRef<Coordinates | null>(null);
  const placeRef = useRef("");
  const abort = useRef<AbortController | null>(null);
  const mapNode = useRef<HTMLDivElement>(null);
  const map = useRef<NaverMapInstance | null>(null);
  const markers = useRef<NaverMarkerInstance[]>([]);
  const markerListeners = useRef<unknown[]>([]);

  const locateAgain = useCallback(() => {
    lastAccepted.current = null;
    lastGeocoded.current = null;
    placeRef.current = "";
    setPlace("");
    setMessage("");
    setState("locating");
    setWatchGeneration(value => value + 1);
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLocationPermission("checking");
    void inspectLocationPermission(navigator).then(permission => {
      if (cancelled) return;
      setLocationPermission(permission);
      if (permission === "granted") setState("locating");
      else if (permission === "unsupported") {
        setState("error");
        setMessage("이 기기에서는 위치 정보를 사용할 수 없습니다.");
      } else setState("idle");
    });
    return () => { cancelled = true; };
  }, [open]);

  useEffect(() => {
    if (!open || locationPermission !== "granted") {
      abort.current?.abort();
      return;
    }
    setState("locating");
    const watchId = navigator.geolocation.watchPosition(position => {
      const next = { lat: position.coords.latitude, lng: position.coords.longitude, at: Date.now(), accuracy: position.coords.accuracy };
      if (!shouldRefreshLocation(lastAccepted.current, next)) return;
      lastAccepted.current = next;
      setCoords(next);
    }, error => {
      setState("error");
      if (error.code === error.PERMISSION_DENIED) {
        setLocationPermission("denied");
        setMessage("위치 권한이 차단되어 있습니다.");
      } else {
        setLocationPermission("prompt");
        setMessage("현재 위치를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.");
      }
    }, { enableHighAccuracy: false, maximumAge: 20_000, timeout: 12_000 });
    return () => navigator.geolocation.clearWatch(watchId);
  }, [open, locationPermission, watchGeneration]);

  const enableLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationPermission("unsupported");
      setState("error");
      return;
    }
    setLocationPermission("requesting");
    setState("locating");
    setMessage("");
    void requestCurrentLocation(navigator.geolocation).then(sample => {
      const next = { ...sample, at: Date.now() };
      lastAccepted.current = next;
      setCoords(next);
      setLocationPermission("granted");
    }).catch((error: GeolocationPositionError) => {
      if (error.code === error.PERMISSION_DENIED) {
        setLocationPermission("denied");
        setMessage("이미 차단된 권한은 브라우저가 다시 물을 수 없습니다.");
      } else {
        setLocationPermission("prompt");
        setState("error");
        setMessage("현재 위치를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.");
      }
    });
  }, []);

  const fetchMobility = useCallback(async (activeCoords: Coordinates, activeKind: MobilityKind, activeFuelType: FuelType, activeParkingMode: ParkingMode) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setState("loading");
    setMessage("");
    setResult(null);
    try {
      const maps = await loadNaverMaps(mapClientId);
      const prior = lastGeocoded.current;
      let nextPlace = placeRef.current;
      if (!prior || prior.lat !== activeCoords.lat || prior.lng !== activeCoords.lng) {
        nextPlace = await retryTransient(() => reverseAddress(maps, activeCoords), 2, 450);
        lastGeocoded.current = activeCoords;
        placeRef.current = nextPlace;
      }
      if (controller.signal.aborted) return;
      setPlace(nextPlace);
      let body: MobilityResponse | null = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const response = await fetch("/api/mobility", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ kind: activeKind, lat: activeCoords.lat, lng: activeCoords.lng, place: nextPlace, fuelType: activeFuelType, parkingMode: activeParkingMode }),
          signal: controller.signal,
          cache: "no-store",
        });
        const candidate = await response.json() as MobilityResponse;
        if (response.ok && candidate.ok === true && Array.isArray(candidate.items)) {
          body = candidate;
          break;
        }
        if (!shouldRetryMobilityResponse(response.status, attempt)) throw new Error("upstream-failed");
        await new Promise(resolve => window.setTimeout(resolve, 650));
        if (controller.signal.aborted) return;
      }
      if (!body) throw new Error("upstream-failed");
      setResult(body);
      setState("ready");
    } catch (error) {
      if (controller.signal.aborted) return;
      setState("error");
      setMessage(error instanceof Error && error.message === "map-not-configured" ? "지도 연결 설정을 확인하고 있습니다." : "주변 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
    }
  }, [mapClientId]);

  useEffect(() => {
    if (!open || !coords) return;
    void fetchMobility(coords, kind, fuelType, parkingMode);
    return () => abort.current?.abort();
  }, [open, coords, kind, fuelType, parkingMode, fetchMobility]);

  useEffect(() => {
    if (!open || !coords || !mapNode.current) return;
    let cancelled = false;
    void loadNaverMaps(mapClientId).then(maps => {
      if (cancelled || !mapNode.current) return;
      const center = new maps.LatLng(coords.lat, coords.lng);
      if (!map.current) map.current = new maps.Map(mapNode.current, { center, zoom: 15, scaleControl: false, logoControlOptions: { position: 2 } });
      else { map.current.setCenter(center); map.current.setZoom(15); maps.Event.trigger(map.current, "resize"); }
      for (const listener of markerListeners.current) maps.Event.removeListener(listener);
      markerListeners.current = [];
      for (const marker of markers.current) marker.setMap(null);
      markers.current = [new maps.Marker({ position: center, map: map.current, title: "현재 위치", icon: { content: '<span class="map-current-dot" aria-hidden="true"></span>', anchor: { x: 9, y: 9 } } })];
      const visiblePoints = [center];
      for (const item of result?.items ?? []) {
        const lat = asNumber(item.lat), lng = asNumber(item.lng);
        if (lat === null || lng === null) continue;
        const name = asString(item.name);
        const address = asString(item.address);
        const position = new maps.LatLng(lat, lng);
        visiblePoints.push(position);
        const marker = new maps.Marker({ position, map: map.current, title: name, clickable: true });
        markers.current.push(marker);
        markerListeners.current.push(maps.Event.addListener(marker, "click", () => {
          window.open(naverPlaceSearchUrl(name, address), "_blank", "noopener,noreferrer");
        }));
      }
      if (visiblePoints.length > 1) map.current.fitBounds(visiblePoints, { top: 24, right: 24, bottom: 24, left: 24, maxZoom: 15 });
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [open, coords, result, mapClientId]);

  const items = result?.items ?? [];
  return <section className={open ? "mobility-panel is-open" : "mobility-panel"} aria-label="내 주변 운전 정보">
    <button className="mobility-toggle" type="button" aria-expanded={open} aria-controls="mobility-panel-body" onClick={() => setOpen(value => !value)}>
      <span><strong>내 주변 운전 정보</strong><small>주차 · 주유 · 충전</small></span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
    </button>
    <div className="mobility-body" id="mobility-panel-body" inert={!open}>
      <div className="mobility-body-inner">
        {locationPermission !== "granted" ? <div className="location-permission-card" aria-live="polite">
          <span className="location-permission-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M12 21s6-5.1 6-11a6 6 0 1 0-12 0c0 5.9 6 11 6 11Z" /><circle cx="12" cy="10" r="2" /></svg>
          </span>
          {locationPermission === "checking" || locationPermission === "requesting" ? <>
            <h2>{locationPermission === "requesting" ? "위치 권한 요청 중" : "위치 권한 확인 중"}</h2>
            <p>{locationPermission === "requesting" ? "휴대폰에 표시되는 권한 창에서 ‘허용’을 선택해 주세요." : "이 기기에서 사용할 수 있는지 확인하고 있습니다."}</p>
            <span className="mobility-spinner" />
          </> : locationPermission === "denied" ? <>
            <h2>위치 권한이 차단되어 있습니다</h2>
            <p>이미 차단된 권한은 웹앱이 다시 띄울 수 없습니다. 브라우저의 이 사이트 권한에서 위치를 허용한 뒤 다시 눌러 주세요.</p>
            <button type="button" onClick={enableLocation}>권한 다시 확인</button>
          </> : locationPermission === "unsupported" ? <>
            <h2>위치를 사용할 수 없습니다</h2>
            <p>이 브라우저 또는 기기에서는 위치 기능을 지원하지 않습니다.</p>
          </> : <>
            <h2>내 주변 정보를 볼까요?</h2>
            <p>{message || "주차장·주유소·충전소를 찾기 위해 현재 위치가 필요합니다. 위치는 저장하지 않고 패널을 연 동안에만 사용합니다."}</p>
            <button type="button" onClick={enableLocation}>위치 허용하기</button>
          </>}
        </div> : <>
        <nav className="mobility-tabs" aria-label="주변 정보 종류">
          {(Object.keys(kindLabels) as MobilityKind[]).map(value => <button key={value} aria-pressed={kind === value} onClick={() => setKind(value)}>{kindLabels[value]}</button>)}
        </nav>
        {kind === "parking" && <div className="parking-modes" aria-label="주차장 정렬 방식">
          {(Object.keys(parkingLabels) as ParkingMode[]).map(value => <button key={value} aria-pressed={parkingMode === value} onClick={() => setParkingMode(value)}>{parkingLabels[value]}</button>)}
        </div>}
        {kind === "fuel" && <div className="fuel-types" aria-label="유종">
          {(Object.keys(fuelLabels) as FuelType[]).map(value => <button key={value} aria-pressed={fuelType === value} onClick={() => setFuelType(value)}>{fuelLabels[value]}</button>)}
        </div>}
        <div className="mobility-location-line">
          <div><strong>{place || (state === "locating" ? "현재 위치 확인 중" : "현재 위치")}</strong>{coords && <small>정확도 약 {Math.round(coords.accuracy)}m · 이동 시 자동 갱신</small>}</div>
          <button onClick={locateAgain}>위치 새로고침</button>
        </div>
        <div className="mobility-map" ref={mapNode} role="img" aria-label="네이버 지도에서 현재 위치와 주변 시설 표시" />
        {(state === "locating" || state === "loading") && <div className="mobility-state" role="status"><span className="mobility-spinner" />{state === "locating" ? "위치 권한을 확인하고 있습니다." : `${kindLabels[kind]} 정보를 불러오고 있습니다.`}</div>}
        {state === "error" && <div className="mobility-state is-error" role="status"><p>{message}</p><button onClick={locateAgain}>다시 시도</button></div>}
        {state === "ready" && <>
          <p className="mobility-note">{kind === "parking" ? `${parkingLabels[parkingMode]} · 요금·운영 정보는 공공데이터 기준이며 현장과 다를 수 있습니다.${result?.realtimeAvailable ? " 확인된 시설은 실시간 잔여면도 표시합니다." : ""}` : kind === "fuel" ? "오피넷 가격순 · 반경 5km · 거리가 멀어도 저렴한 주유소를 함께 표시합니다. 가격 기준시점은 주유소마다 다를 수 있습니다." : `충전 상태 ${result?.updatedAgo ? `${result.updatedAgo} 갱신 · ` : ""}현장 상태와 다를 수 있습니다.`}</p>
          {kind === "parking" && vehicleEcoType !== "none" && <p className="eco-policy-note"><strong>{vehicleEcoOptions.find(option => option.value === vehicleEcoType)?.label}</strong> 설정됨 · 표시 요금은 할인 전 정보입니다. 실제 감면 대상과 적용 조건은 주차장 안내에서 확인해 주세요.</p>}
          <div className="mobility-results">
            {items.map((item, index) => {
              const name = asString(item.name) || `${kindLabels[kind]} 시설 ${index + 1}`;
              const address = asString(item.address);
              const available = asNumber(item.available), capacity = asNumber(item.capacity), price = asNumber(item.price), distanceM = asNumber(item.distanceM);
              return <article className="mobility-result" key={`${name}-${index}`}>
                <div><span className="mobility-index">{String(index + 1).padStart(2, "0")}</span><div><h3>{name}</h3><p>{kind === "parking" ? [asString(item.category), asString(item.distance), address].filter(Boolean).join(" · ") : kind === "fuel" ? [asString(item.brand), distanceM === null ? "" : `${Math.round(distanceM).toLocaleString("ko-KR")}m`].filter(Boolean).join(" · ") : [asString(item.distance), asString(item.charger)].filter(Boolean).join(" · ")}</p></div></div>
                <div className="mobility-result-meta">
                  {kind === "parking" && <div className="parking-fee-lines">{parkingFeeLines({ available: available ?? undefined, capacity: capacity ?? undefined, fee: asString(item.fee) || undefined, providerFree: item.providerFree === true }).map(line => <strong key={line}>{line}</strong>)}</div>}
                  {kind === "fuel" && <strong>{price === null ? "가격 확인 필요" : `${price.toLocaleString("ko-KR")}원/L`}</strong>}
                  {kind === "charging" && <strong>{asString(item.status) || "상태 미확인"}</strong>}
                  <a href={naverPlaceSearchUrl(name, address)} target="_blank" rel="noopener noreferrer">네이버 지도 ↗</a>
                </div>
              </article>;
            })}
          </div>
        </>}
        </>}
        <p className="mobility-privacy">위치는 이 패널을 연 동안에만 사용하며 저장하지 않습니다. 200m 이상 이동하고 30초가 지난 경우에만 자동 갱신합니다.</p>
      </div>
    </div>
  </section>;
}
