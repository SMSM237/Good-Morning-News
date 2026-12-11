export type LocationPermissionState = PermissionState | "unsupported";

type LocationNavigator = {
  geolocation?: Pick<Geolocation, "getCurrentPosition">;
  permissions?: Pick<Permissions, "query">;
};

export async function inspectLocationPermission(source: LocationNavigator): Promise<LocationPermissionState> {
  if (!source.geolocation) return "unsupported";
  if (!source.permissions) return "prompt";
  try {
    const status = await source.permissions.query({ name: "geolocation" });
    return status.state;
  } catch {
    return "prompt";
  }
}

export function requestCurrentLocation(geolocation: Pick<Geolocation, "getCurrentPosition">) {
  return new Promise<{ lat: number; lng: number; accuracy: number }>((resolve, reject) => {
    geolocation.getCurrentPosition(position => resolve({
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracy: position.coords.accuracy,
    }), reject, { enableHighAccuracy: false, maximumAge: 20_000, timeout: 12_000 });
  });
}
