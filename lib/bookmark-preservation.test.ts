import { describe, expect, it } from "vitest";
import { canWriteBookmarkStorage, inspectStoredBookmarks, maxBookmarkImportBytes, snapshotBookmark } from "./browser-state";

const saved = snapshotBookmark({ id: "1", type: "news", category: "biotechnology", title: "제목", sourceUrl: "https://example.com/1" })!;
const exportText = (bookmarks: unknown[]) => JSON.stringify({ version: 2, bookmarks });

describe("existing bookmark storage preservation", () => {
  it.each(["{broken json", "", "null", exportText([saved, { title: "unreadable record" }]), "x".repeat(maxBookmarkImportBytes + 1)])("locks unreadable or partially rejected raw storage", raw => {
    const state = inspectStoredBookmarks(raw);
    expect(state.status).toBe("protected");
    expect(state.raw).toBe(raw);
    expect(canWriteBookmarkStorage(state)).toBe(false);
  });
  it("keeps accepted records visible without permitting replacement of rejected ones", () => {
    const state = inspectStoredBookmarks(exportText([saved, {}]));
    expect(state.accepted).toEqual([saved]);
    expect(state.reason).toBe("rejected-items");
    expect(canWriteBookmarkStorage(state)).toBe(false);
  });
  it("distinguishes a missing key from denied access", () => {
    expect(inspectStoredBookmarks(null).status).toBe("missing");
    expect(canWriteBookmarkStorage(inspectStoredBookmarks(null))).toBe(true);
    expect(inspectStoredBookmarks(undefined).reason).toBe("unreadable");
    expect(canWriteBookmarkStorage(inspectStoredBookmarks(undefined))).toBe(false);
  });
  it("permits fully healthy stored data, including an explicit empty export", () => {
    for (const raw of [exportText([]), exportText([saved])]) {
      const state = inspectStoredBookmarks(raw);
      expect(state.status).toBe("healthy");
      expect(state.raw).toBe(raw);
      expect(canWriteBookmarkStorage(state)).toBe(true);
    }
  });
});
