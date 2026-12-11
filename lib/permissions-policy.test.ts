import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("browser permissions policy", () => {
  it("allows this PWA to request geolocation while keeping other origins blocked", () => {
    const config = readFileSync(new URL("../next.config.ts", import.meta.url), "utf8");
    expect(config).toContain("geolocation=(self)");
    expect(config).not.toContain("geolocation=()");
  });
});
