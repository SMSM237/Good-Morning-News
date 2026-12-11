import { describe, expect, it } from "vitest";
import { snapshotBookmark, parseBookmarkImport, createBookmarkExport, bookmarkPresentation, inspectStoredBookmarks, withBookmarkWriteLock } from "./browser-state";

const legacy = {
  id: "api-id", type: "news" as const, category: "biotechnology", title: "API headline",
  summary: "API description", publisher: "API publisher", publishedAt: "2026-10-25T00:00:00Z",
  sourceUrl: "https://example.com/article?utm_source=api", canonicalUrl: "https://example.com/article",
  savedAt: "2026-10-25T01:00:00Z",
};
const link = { type: "news" as const, canonicalUrl: "https://example.com/article", savedAt: legacy.savedAt };

describe("URL-only bookmark boundary", () => {
  it("keeps only the URL, saved time and user section when bookmarking an article", () => {
    expect(snapshotBookmark(legacy, legacy.savedAt)).toEqual(link);
  });
  it("reads legacy snapshots without carrying API content into the new record", () => {
    const raw = JSON.stringify({ version: 1, bookmarks: [legacy] });
    expect(parseBookmarkImport(raw)).toEqual({ accepted: [link], rejected: 0 });
    expect(inspectStoredBookmarks(raw)).toMatchObject({ status: "healthy", raw, accepted: [link] });
  });
  it("serializes a whitelisted v2 envelope even when the input contains old metadata", () => {
    const result = createBookmarkExport([legacy], legacy.savedAt);
    expect(result).toEqual({ version: 2, exportedAt: legacy.savedAt, bookmarks: [link] });
    expect(parseBookmarkImport(JSON.stringify(result))).toEqual({ accepted: [link], rejected: 0 });
    expect(legacy.title).toBe("API headline");
  });
  it("imports minimal v2 links, strips unknown metadata and rejects unsafe URLs", () => {
    expect(parseBookmarkImport(JSON.stringify({ version: 2, bookmarks: [
      { ...link, title: "must not persist", summary: "must not persist" },
      { ...link, canonicalUrl: "javascript:alert(1)" },
    ] }))).toEqual({ accepted: [link], rejected: 1 });
  });
  it("refuses ambiguous legacy source and canonical URL pairs", () => {
    expect(parseBookmarkImport(JSON.stringify({ version: 1, bookmarks: [
      { ...legacy, canonicalUrl: "https://unrelated.example/" },
    ] })).accepted).toHaveLength(0);
  });
  it("resolves a live title only while a matching item is in the current feed", () => {
    expect(bookmarkPresentation(link, [legacy])).toMatchObject({ title: "API headline", matched: true });
    expect(bookmarkPresentation(link, [])).toMatchObject({ title: "example.com", matched: false, urlLabel: "example.com/article" });
    expect(link).not.toHaveProperty("title");
  });
  it("does not match another section or a different URL", () => {
    expect(bookmarkPresentation(link, [{ ...legacy, type: "automotive", category: "new_cars" }]).matched).toBe(false);
    expect(bookmarkPresentation(link, [{ ...legacy, sourceUrl: "https://example.com/other" }]).matched).toBe(false);
  });
  it.each([["news"], { toString: () => "news" }, null, 1].map(value => ({ value })))("rejects a non-string section %j", ({ value: type }) => {
    const raw = JSON.stringify({ version: 2, bookmarks: [{ ...link, type }] });
    expect(inspectStoredBookmarks(raw).status).toBe("protected");
    expect(inspectStoredBookmarks(JSON.stringify({ version: 1, bookmarks: [{ ...legacy, type }] })).status).toBe("protected");
    expect(() => createBookmarkExport([{ ...link, type } as unknown as typeof link])).toThrow("invalid-bookmark");
  });
  it("decodes a live title exactly as the article list does", () => {
    expect(bookmarkPresentation(link, [{ ...legacy, title: "A &amp; B &middot; C" }]).title).toBe("A & B · C");
  });
  it("executes writes only inside an acquired origin-wide lock", async () => {
    let entered = false;
    const locks = { request: async (name: string, options: unknown, callback: (lock: object | null) => boolean) => {
      expect(name).toBe("briefing.bookmarks.v1");
      expect(options).toEqual({ ifAvailable: true });
      entered = true;
      return callback({});
    } };
    expect(await withBookmarkWriteLock(locks as unknown as LockManager, () => entered)).toBe(true);
  });
  it("never writes without cross-tab coordination or while another write is active", async () => {
    let writes = 0;
    const locks = { request: async (_name: string, _options: unknown, callback: (lock: null) => unknown) => callback(null) };
    await expect(withBookmarkWriteLock(undefined, () => ++writes)).rejects.toThrow("lock-unavailable");
    await expect(withBookmarkWriteLock(locks as unknown as LockManager, () => ++writes)).rejects.toThrow("lock-busy");
    expect(writes).toBe(0);
  });
});
