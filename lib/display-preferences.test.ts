import { expect, it } from "vitest";
import { parsePreferences, emptyProfile } from "./browser-state";

const prefs = { version: 2, categories: ["biotechnology", "stocks", "international_affairs"], profile: emptyProfile };
it("restores device scale while migrating old preferences at 100 percent", () => {
  expect(parsePreferences(prefs)?.displayScale).toBe(100);
  expect(parsePreferences(prefs)?.vehicleEcoType).toBe("none");
  expect(parsePreferences({ ...prefs, displayScale: 85 })?.displayScale).toBe(85);
  expect(parsePreferences({ ...prefs, displayScale: 120 })?.displayScale).toBe(120);
});
it("invalid scale never discards valid news preferences", () => {
  for (const displayScale of [0, 79, 121, 80.5, "90", null, Infinity, NaN]) {
    const result = parsePreferences({ ...prefs, displayScale });
    expect(result?.displayScale).toBe(100);
    expect(result?.categories).toEqual(prefs.categories);
  }
});

it.each(Array.from({ length: 41 }, (_, index) => 80 + index))("restores the selected %i percent without five-point snapping", displayScale => {
  expect(parsePreferences({ ...prefs, version: 3, displayScale })?.displayScale).toBe(displayScale);
});

it("retains one-percent scale values across a saved preferences JSON round trip", () => {
  const stored = JSON.stringify({ ...prefs, version: 3, displayScale: 103, vehicleEcoType: "electric_hydrogen" });
  const restored = parsePreferences(JSON.parse(stored));
  expect(restored?.displayScale).toBe(103);
  expect(restored?.categories).toEqual(prefs.categories);
  expect(restored?.vehicleEcoType).toBe("electric_hydrogen");
});

it("stores a valid eco vehicle type per device and safely defaults invalid values", () => {
  expect(parsePreferences({ ...prefs, version: 3, vehicleEcoType: "electric_hydrogen" })?.vehicleEcoType).toBe("electric_hydrogen");
  expect(parsePreferences({ ...prefs, version: 3, vehicleEcoType: "low_emission_2" })?.vehicleEcoType).toBe("low_emission_2");
  expect(parsePreferences({ ...prefs, version: 3, vehicleEcoType: "unknown" })?.vehicleEcoType).toBe("none");
});
