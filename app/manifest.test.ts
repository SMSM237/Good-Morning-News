import { describe, expect, it } from "vitest";

import manifest from "./manifest";

describe("PWA manifest icons", () => {
  it("serves separate any and maskable assets with cache-busting filenames", () => {
    expect(manifest().icons).toEqual([
      { src: "/icons/app-icon-v3-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/app-icon-v3-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/app-icon-maskable-v3-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ]);
  });
});
