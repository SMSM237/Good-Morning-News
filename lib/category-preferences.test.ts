import { describe, expect, it } from "vitest";

import {
  addDraftCategory,
  buildCategoryPages,
  normalizeCategorySelection,
  removeDraftCategory,
} from "./category-preferences";

describe("device category preferences", () => {
  it("restores exactly three valid categories in catalog order", () => {
    expect(
      normalizeCategorySelection([
        "science_space",
        "biotechnology",
        "ai_semiconductors",
      ]),
    ).toEqual(["biotechnology", "ai_semiconductors", "science_space"]);
  });

  it("falls back to the original three categories for malformed saved data", () => {
    expect(normalizeCategorySelection(["stocks", "stocks", "unknown"])).toEqual([
      "biotechnology",
      "stocks",
      "international_affairs",
    ]);
  });

  it("does not allow a fourth draft category until one is removed", () => {
    const selected = ["biotechnology", "stocks", "international_affairs"] as const;

    expect(addDraftCategory([...selected], "ai_semiconductors")).toEqual(selected);
    expect(
      addDraftCategory(removeDraftCategory([...selected], "stocks"), "ai_semiconductors"),
    ).toEqual(["biotechnology", "international_affairs", "ai_semiconductors"]);
  });

  it("puts the three device choices first and exposes all categories as 3, 3, 2 pages", () => {
    expect(
      buildCategoryPages([
        "ai_semiconductors",
        "real_estate",
        "society_policy",
      ]),
    ).toEqual([
      ["ai_semiconductors", "real_estate", "society_policy"],
      ["biotechnology", "stocks", "international_affairs"],
      ["economy_finance", "science_space"],
    ]);
  });
});
