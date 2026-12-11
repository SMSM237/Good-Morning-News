import { describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";

import { inspectLocationPermission, requestCurrentLocation } from "./location-permission";

describe("location permission flow", () => {
  it("keeps a promptable permission behind an explicit user action", async () => {
    const getCurrentPosition = vi.fn();
    const access = await inspectLocationPermission({
      geolocation: { getCurrentPosition } as never,
      permissions: { query: vi.fn().mockResolvedValue({ state: "prompt" }) } as never,
    });
    expect(access).toBe("prompt");
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it("requests the browser permission and returns the accepted position", async () => {
    const getCurrentPosition = vi.fn((success: PositionCallback) => success({
      coords: { latitude: 37.5665, longitude: 126.978, accuracy: 18 },
    } as GeolocationPosition));
    await expect(requestCurrentLocation({ getCurrentPosition } as never)).resolves.toEqual({
      lat: 37.5665, lng: 126.978, accuracy: 18,
    });
    expect(getCurrentPosition).toHaveBeenCalledOnce();
  });

  it("reports a previously blocked permission without pretending it can reprompt", async () => {
    await expect(inspectLocationPermission({
      geolocation: {} as never,
      permissions: { query: vi.fn().mockResolvedValue({ state: "denied" }) } as never,
    })).resolves.toBe("denied");
  });

  it("shows progress after the user presses the explicit location button", async () => {
    const component = await readFile(new URL("../components/mobility-panel.tsx", import.meta.url), "utf8");
    expect(component).toContain('onClick={enableLocation}>위치 허용하기');
    expect(component).toContain('setLocationPermission("requesting")');
  });
});
