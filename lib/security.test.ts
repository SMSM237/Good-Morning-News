import { describe, expect, it } from "vitest";

import { extractBearerToken, noIndexHeaders } from "./security";

describe("ingestion authorization", () => {
  it("extracts a non-empty bearer token for database verification", () => {
    expect(extractBearerToken("Bearer opaque-token")).toBe("opaque-token");
    expect(extractBearerToken("Basic opaque-token")).toBeNull();
    expect(extractBearerToken("Bearer ")).toBeNull();
  });

});

describe("crawler blocking", () => {
  it("returns a browser-accessible response that search engines must not index", () => {
    expect(noIndexHeaders()).toEqual({
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Cache-Control": "private, no-store",
    });
  });
});
