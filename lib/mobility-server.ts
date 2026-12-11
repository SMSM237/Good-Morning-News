import "server-only";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { FuelStation, FuelType, ParkingMode } from "./mobility";
import { parseEvMcpText, parseOpinetResponse, parseParkingMcpText } from "./mobility";
import { createOpinetUrl, extractMcpText, katecToWgs84, mergeParkingItems, parkingSearchCall, wgs84ToKatec } from "./mobility-server-pure";

const parkingEndpoint = new URL("https://find-parking-mcp.playmcp-endpoint.kakaocloud.io/mcp");
async function withParkingClient<T>(work: (client: Client) => Promise<T>) {
  const client = new Client({ name: "today-briefing", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(parkingEndpoint);
  await client.connect(transport);
  try {
    return await work(client);
  } finally {
    await client.close().catch(() => undefined);
  }
}

async function callTool(client: Client, name: string, args: Record<string, unknown>) {
  return extractMcpText(await client.callTool({ name, arguments: args }, undefined, { timeout: 12_000 }));
}

export async function queryParking(place: string, parkingMode: ParkingMode = "cheap") {
  return withParkingClient(async client => {
    const primary = parkingSearchCall(parkingMode, place);
    const [primaryResult, liveResult] = await Promise.allSettled([
      callTool(client, primary.name, primary.arguments),
      callTool(client, "search_realtime_parking", { place, radius_m: 3000, limit: 15, min_available: 1, include_full: false }),
    ]);
    const primaryItems = primaryResult.status === "fulfilled" ? parseParkingMcpText(primaryResult.value).map(item => parkingMode === "free" ? { ...item, providerFree: true } : item) : [];
    const live = liveResult.status === "fulfilled" ? parseParkingMcpText(liveResult.value) : [];
    const items = mergeParkingItems(primaryItems, live).slice(0, 15);
    if (!items.length) throw new Error("parking-unavailable");
    return { items, parkingMode, realtimeAvailable: live.some(item => typeof item.available === "number") };
  });
}

export async function queryCharging(place: string) {
  return withParkingClient(async client => {
    // The provider counts physical chargers toward `limit`, so request a wider
    // pool first and then return up to 15 unique stations after grouping.
    const text = await callTool(client, "search_ev_chargers_near_place", { place, radius_m: 1500, charger_speed: "all", operator: "all", limit: 50 });
    const result = parseEvMcpText(text);
    if (!result.items.length) throw new Error("charging-unavailable");
    return { ...result, items: result.items.slice(0, 15) };
  });
}

export async function queryFuel(lat: number, lng: number, fuelType: FuelType): Promise<Array<FuelStation & { lat: number; lng: number }>> {
  const key = process.env.OPINET_API_KEY?.trim();
  if (!key) throw new Error("opinet-not-configured");
  const { x, y } = wgs84ToKatec(lat, lng);
  const response = await fetch(createOpinetUrl({ key, x, y, fuelType }), { signal: AbortSignal.timeout(10_000), cache: "no-store" });
  if (!response.ok) throw new Error("opinet-failed");
  const stations = parseOpinetResponse(await response.json()).slice(0, 20);
  if (!stations.length) throw new Error("fuel-unavailable");
  return stations.map(station => ({ ...station, ...katecToWgs84(station.katecX, station.katecY) }));
}
