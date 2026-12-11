import { describe, expect, it } from "vitest";

import { normalizeCategoryCounts } from "./categories";

describe("category catalog compatibility", () => {
  it("fills new category counts with zero when reading a legacy three-category digest", () => {
    expect(
      normalizeCategoryCounts({
        biotechnology: 10,
        stocks: 10,
        international_affairs: 10,
      }),
    ).toEqual({
      biotechnology: 10,
      stocks: 10,
      international_affairs: 10,
      ai_semiconductors: 0,
      economy_finance: 0,
      real_estate: 0,
      science_space: 0,
      society_policy: 0,
    });
  });
});
