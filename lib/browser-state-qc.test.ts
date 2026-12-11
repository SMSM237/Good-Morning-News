import { describe, expect, it } from "vitest";
import { canonicalizeBrowserUrl, emptyProfile, maxBookmarkCount, maxBookmarkImportBytes, mergeBookmarks, parseBookmarkImport, parseBriefingItem, parseFeed, parsePreferences, parseShoppingProfile, snapshotBookmark } from "./browser-state";
const item = {
  id: "one",
  type: "news" as const,
  category: "biotechnology",
  title: "제목",
  sourceUrl: "https://example.com/one",
  summary: "요약",
  publisher: "매체",
  publishedAt: "2026-09-07T01:00:00Z"
};
const saved = snapshotBookmark(item, "2026-09-07T02:00:00Z")!;
const profile = {
  age: "30대",
  gender: "직접 밝히지 않음",
  interests: ["digital", "living", "hobby"]
};
describe("QC adversarial browser state", () => {
  it.each([null, {}, {
    ...profile,
    interests: null
  }, {
    ...profile,
    interests: ["digital", "digital", "hobby"]
  }, {
    ...profile,
    interests: ["fake", "living", "hobby"]
  }, {
    ...profile,
    age: "unknown"
  }, {
    ...profile,
    gender: {}
  }])("rejects malformed shopping profile %j", value => {
    expect(parseShoppingProfile(value)).toBeNull();
  });
  it("accepts news-only atomic preferences and rejects partial or unknown categories", () => {
    const prefs = {
      version: 2,
      categories: ["biotechnology", "stocks", "international_affairs"],
      profile: emptyProfile
    };
    expect(parsePreferences(prefs)?.profile).toEqual(emptyProfile);
    expect(parsePreferences({
      ...prefs,
      profile: {
        ...emptyProfile,
        age: "30대"
      }
    })).toBeNull();
    expect(parsePreferences({
      ...prefs,
      categories: ["bad", "x", "y"]
    })).toBeNull();
    expect(parseShoppingProfile(profile)).toEqual(profile);
  });
  it.each(["https://user:secret@example.com/a", "javascript:alert(1)", "data:text/plain,x", "https://example.com/" + "x".repeat(4096)])("rejects unsafe source %s", url => {
    expect(canonicalizeBrowserUrl(url)).toBeNull();
  });
  it.each([{
    summary: {}
  }, {
    publisher: []
  }, {
    title: " "
  }, {
    id: ""
  }, {
    category: "fake"
  }, {
    publishedAt: "not-a-date"
  }, {
    summary: "x".repeat(8001)
  }, {
    canonicalUrl: {}
  }, {
    savedAt: "invalid"
  }])("rejects bad optional/required snapshot fields %j", fields => {
    expect(parseBookmarkImport(JSON.stringify({
      version: 1,
      bookmarks: [{
        ...item,
        canonicalUrl: item.sourceUrl,
        savedAt: saved.savedAt,
        ...fields
      }]
    }))).toEqual({
      accepted: [],
      rejected: 1
    });
  });
  it("whitelists link records and round-trips own export", () => {
    const result = parseBookmarkImport(JSON.stringify({
      version: 2,
      exportedAt: saved.savedAt,
      bookmarks: [{
        ...saved,
        extra: {
          reactObject: true
        }
      }]
    }));
    expect(result.accepted).toEqual([saved]);
    expect(result.accepted[0]).not.toHaveProperty("extra");
  });
  it("rejects oversized text and excessive merged totals without mutation", () => {
    expect(() => parseBookmarkImport(" ".repeat(maxBookmarkImportBytes + 1))).toThrow("file-too-large");
    const current = Array.from({
      length: maxBookmarkCount
    }, (_, i) => ({
      ...saved,
      canonicalUrl: `https://example.com/${i}`,
      sourceUrl: `https://example.com/${i}`
    }));
    expect(() => mergeBookmarks(current, [{
      ...saved,
      canonicalUrl: "https://example.com/extra"
    }])).toThrow("too-many-items");
    expect(current).toHaveLength(maxBookmarkCount);
  });
  it("rejects malformed feeds without allowing one kind to impersonate another", () => {
    const feed = {
      kind: "automotive",
      generatedAt: saved.savedAt,
      status: "ready",
      items: [{
        ...item,
        type: "automotive",
        category: "new_cars"
      }]
    };
    expect(parseFeed(feed, "automotive")?.items).toHaveLength(1);
    expect(parseFeed({
      ...feed,
      generatedAt: "bad"
    }, "automotive")).toBeNull();
    expect(parseFeed({
      ...feed,
      items: [item]
    }, "automotive")).toBeNull();
    expect(parseBriefingItem({
      ...item,
      publisher: {
        type: "div"
      }
    })).toBeNull();
  });
});
