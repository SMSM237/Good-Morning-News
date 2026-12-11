import { describe, expect, it } from "vitest";
import { canonicalizeBrowserUrl, mergeBookmarks, parseBookmarkImport, snapshotBookmark } from "./browser-state";

describe("browser bookmark state", () => {
  it("allows only http(s) and removes tracking", () => {
    expect(canonicalizeBrowserUrl("https://Example.com/a/?utm_source=x#top")).toBe("https://example.com/a");
    expect(canonicalizeBrowserUrl("javascript:alert(1)")).toBeNull();
  });
  it("deduplicates by type and canonical URL", () => {
    const item = snapshotBookmark({ id: "1", type: "news", category: "biotechnology", title: "제목", sourceUrl: "https://example.com/a" })!;
    expect(mergeBookmarks([item], [{ ...item, savedAt: "2026-10-25T02:00:00Z" }])).toEqual([item]);
  });
  it("previews valid and rejected imports", () => {
    const valid = snapshotBookmark({ id: "1", type: "shopping", category: "digital", title: "키보드", sourceUrl: "https://shopping.naver.com/search/all?query=x" })!;
    expect(parseBookmarkImport(JSON.stringify({ version: 2, bookmarks: [valid, { bad: true }] }))).toEqual({ accepted: [valid], rejected: 1 });
  });
});
