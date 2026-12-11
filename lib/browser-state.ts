import { automotiveCategoryCatalog, shoppingInterestCatalog, type BriefingItem, type Feed, type ShoppingInterest } from "./briefing-types";
import { categoryCatalog, type CategoryKey } from "./categories";
import { isCompleteCategorySelection } from "./category-preferences";
import { decodeText } from './text-content.mjs';
export const profileStorageKey = "briefing.shoppingProfile.v1";
export const preferencesStorageKey = "briefing.preferences.v2";
export const bookmarkStorageKey = "briefing.bookmarks.v1";
export const guideShownStorageKey = "briefing.guideShown.v1";
export const guideSuppressedStorageKey = "briefing.guideSuppressed.v1";
export const maxBookmarkImportBytes = 512_000;
export const maxBookmarkCount = 1_000;
export const ageOptions = ["10대", "20대", "30대", "40대", "50대", "60대 이상"];
export const genderOptions = ["여성", "남성", "직접 밝히지 않음"];
export const vehicleEcoOptions = [
  { value: "none", label: "해당 없음·모름" },
  { value: "electric_hydrogen", label: "전기·수소차" },
  { value: "low_emission_2", label: "저공해 2종" },
  { value: "low_emission_3", label: "저공해 3종" },
] as const;
export type VehicleEcoType = typeof vehicleEcoOptions[number]["value"];
export type ShoppingProfile = {
  age: string;
  gender: string;
  interests: ShoppingInterest[];
};
/** Link-only record. `type` is the user's section, not an API article snapshot. */
export type BookmarkSnapshot = {
  type: BriefingItem["type"];
  canonicalUrl: string;
  savedAt: string;
};
export type BookmarkExport = {
  version: 2;
  exportedAt: string;
  bookmarks: BookmarkSnapshot[];
};
export const emptyProfile: ShoppingProfile = {
  age: "",
  gender: "",
  interests: []
};
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value);
}
export function validDate(value: unknown): value is string {
  return typeof value === "string" && value.length <= 40 && /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value.slice(0, 10)).toISOString().slice(0, 10) === value.slice(0, 10);
}
export function isEmptyProfile(value: ShoppingProfile) {
  return value.age === "" && value.gender === "" && value.interests.length === 0;
}
export function parseShoppingProfile(value: unknown): ShoppingProfile | null {
  if (!record(value) || typeof value.age !== "string" || typeof value.gender !== "string" || !ageOptions.includes(value.age) || !genderOptions.includes(value.gender) || !Array.isArray(value.interests)) return null;
  const interests = value.interests;
  if (interests.length < 3 || interests.length > 5 || new Set(interests).size !== interests.length || !interests.every(k => shoppingInterestCatalog.some(c => c.key === k))) return null;
  return {
    age: value.age,
    gender: value.gender,
    interests: [...interests] as ShoppingInterest[]
  };
}
export function parsePreferences(value: unknown): {
  categories: CategoryKey[];
  profile: ShoppingProfile;
  displayScale: number;
  vehicleEcoType: VehicleEcoType;
} | null {
  if (!record(value) || value.version !== 2 && value.version !== 3 || !Array.isArray(value.categories) || !isCompleteCategorySelection(value.categories) || !value.categories.every(key => categoryCatalog.some(c => c.key === key))) return null;
  const profile = record(value.profile) && value.profile.age === "" && value.profile.gender === "" && Array.isArray(value.profile.interests) && value.profile.interests.length === 0 ? emptyProfile : parseShoppingProfile(value.profile);
  const vehicleEcoType = vehicleEcoOptions.some(option => option.value === value.vehicleEcoType) ? value.vehicleEcoType as VehicleEcoType : "none";
  return profile ? {
    categories: [...value.categories] as CategoryKey[],
    profile,
    displayScale: typeof value.displayScale === 'number' && Number.isInteger(value.displayScale) && value.displayScale >= 80 && value.displayScale <= 120 ? value.displayScale : 100,
    vehicleEcoType,
  } : null;
}
export function safeReadJson(storage: Pick<Storage, "getItem">, key: string): unknown {
  const raw = storage.getItem(key);
  return raw === null ? null : JSON.parse(raw);
}
export function canonicalizeBrowserUrl(value: string): string | null {
  if (!text(value, 4096)) return null;
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (key.toLowerCase().startsWith("utm_") || ["fbclid", "gclid"].includes(key.toLowerCase())) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
    return url.toString().replace(/\?$/, "");
  } catch {
    return null;
  }
}
export function categoryLabel(kind: BriefingItem["type"], key: string) {
  const catalog = kind === "news" ? categoryCatalog : kind === "shopping" ? shoppingInterestCatalog : automotiveCategoryCatalog;
  return catalog.find(c => c.key === key)?.label ?? "분류 미상";
}
export function parseBriefingItem(value: unknown): BriefingItem | null {
  if (!record(value) || typeof value.type !== "string" || !["news", "shopping", "automotive"].includes(value.type) || !text(value.id, 256) || !text(value.title, 1000) || !text(value.category, 80)) return null;
  const type = value.type as BriefingItem["type"];
  if (categoryLabel(type, value.category) === "분류 미상") return null;
  const sourceUrl = typeof value.sourceUrl === "string" ? canonicalizeBrowserUrl(value.sourceUrl) : null;
  if (!sourceUrl || value.summary != null && !text(value.summary, 8000) || value.publisher !== undefined && !text(value.publisher, 300) || value.publishedAt != null && !validDate(value.publishedAt)) return null;
  return {
    id: value.id,
    type,
    category: value.category,
    title: decodeText(value.title),
    sourceUrl,
    ...(value.summary != null ? {
      summary: value.summary as string
    } : {}),
    ...(value.publisher !== undefined ? {
      publisher: value.publisher as string
    } : {}),
    ...(value.publishedAt !== undefined ? {
      publishedAt: value.publishedAt as string | null
    } : {})
  };
}
export function parseFeed(value: unknown, kind: Feed["kind"]): Feed | null {
  if (!record(value) || value.kind !== kind || !validDate(value.generatedAt) || !["ready", "partial"].includes(String(value.status)) || !Array.isArray(value.items) || value.items.length > 1000) return null;
  const items = value.items.map(parseBriefingItem);
  if (items.some(item => !item || item.type !== kind)) return null;
  return {
    kind,
    generatedAt: value.generatedAt,
    status: value.status as Feed["status"],
    items: items as BriefingItem[]
  };
}
export function bookmarkKey(item: Pick<BookmarkSnapshot, "type" | "canonicalUrl">) {
  return `${item.type}:${item.canonicalUrl}`;
}
export function snapshotBookmark(item: BriefingItem, savedAt = new Date().toISOString()): BookmarkSnapshot | null {
  const parsed = parseBriefingItem(item);
  return parsed && validDate(savedAt) ? {
    type: parsed.type,
    canonicalUrl: parsed.sourceUrl,
    savedAt
  } : null;
}
function parseBookmarkLink(value: unknown): BookmarkSnapshot | null {
  if (!record(value) || typeof value.type !== "string" || !["news", "shopping", "automotive"].includes(value.type) || !validDate(value.savedAt)) return null;
  const canonicalUrl = typeof value.canonicalUrl === "string" ? canonicalizeBrowserUrl(value.canonicalUrl) : null;
  return canonicalUrl ? { type: value.type as BriefingItem["type"], canonicalUrl, savedAt: value.savedAt } : null;
}
/** Always whitelist at the persistence boundary, including export and undo/import paths. */
export function createBookmarkExport(bookmarks: BookmarkSnapshot[], exportedAt = new Date().toISOString()): BookmarkExport {
  if (!validDate(exportedAt)) throw new Error("invalid-date");
  if (bookmarks.length > maxBookmarkCount) throw new Error("too-many-items");
  const links = bookmarks.map(parseBookmarkLink);
  if (links.some(link => !link)) throw new Error("invalid-bookmark");
  return { version: 2, exportedAt, bookmarks: links as BookmarkSnapshot[] };
}
/** Current-feed metadata is resolved in memory only; a bookmark never fetches or archives it. */
export function bookmarkPresentation(bookmark: BookmarkSnapshot, currentItems: BriefingItem[]) {
  const live = currentItems.find(item => item.type === bookmark.type && canonicalizeBrowserUrl(item.sourceUrl) === bookmark.canonicalUrl);
  const url = new URL(bookmark.canonicalUrl);
  return {
    title: live ? decodeText(live.title) : url.hostname.replace(/^www\./, ""),
    category: live ? categoryLabel(live.type, live.category) : "저장한 원문 링크",
    urlLabel: `${url.host}${url.pathname}${url.search}`,
    matched: !!live,
  };
}
export function parseBookmarkImport(content: string): {
  accepted: BookmarkSnapshot[];
  rejected: number;
} {
  if (new TextEncoder().encode(content).length > maxBookmarkImportBytes) throw new Error("file-too-large");
  const input: unknown = JSON.parse(content);
  if (!record(input) || input.version !== 1 && input.version !== 2 || !Array.isArray(input.bookmarks) || input.exportedAt !== undefined && !validDate(input.exportedAt)) throw new Error("invalid-schema");
  if (input.bookmarks.length > maxBookmarkCount) throw new Error("too-many-items");
  const accepted: BookmarkSnapshot[] = [];
  const seen = new Set<string>();
  let rejected = 0;
  for (const raw of input.bookmarks) {
    if (!record(raw) || !validDate(raw.savedAt) || raw.canonicalUrl !== undefined && (typeof raw.canonicalUrl !== "string" || !canonicalizeBrowserUrl(raw.canonicalUrl))) {
      rejected++;
      continue;
    }
    const legacy = input.version === 1 ? snapshotBookmark(raw as unknown as BriefingItem, raw.savedAt) : null;
    const snapshot = input.version === 2 ? parseBookmarkLink(raw) : legacy;
    // Conflicting legacy destinations must not be silently rewritten or discarded.
    if (legacy && raw.canonicalUrl !== undefined && canonicalizeBrowserUrl(raw.canonicalUrl as string) !== legacy.canonicalUrl) {
      rejected++;
      continue;
    }
    if (!snapshot || seen.has(bookmarkKey(snapshot))) {
      rejected++;
      continue;
    }
    seen.add(bookmarkKey(snapshot));
    accepted.push(snapshot);
  }
  return {
    accepted,
    rejected
  };
}
export function mergeBookmarks(current: BookmarkSnapshot[], incoming: BookmarkSnapshot[]) {
  const map = new Map(current.map(item => [bookmarkKey(item), item]));
  for (const item of incoming) if (!map.has(bookmarkKey(item))) map.set(bookmarkKey(item), item);
  if (map.size > maxBookmarkCount) throw new Error("too-many-items");
  return [...map.values()];
}

export type BookmarkStorageState = {
  status: "missing" | "healthy" | "protected";
  accepted: BookmarkSnapshot[];
  raw: string | null;
  reason?: "unreadable" | "invalid-format" | "rejected-items" | "changed";
};

/** undefined means access failed; null means the key was successfully read and absent. */
export function inspectStoredBookmarks(raw: string | null | undefined): BookmarkStorageState {
  if (raw === undefined) return { status: "protected", accepted: [], raw: null, reason: "unreadable" };
  if (raw === null) return { status: "missing", accepted: [], raw: null };
  try {
    const parsed = parseBookmarkImport(raw);
    return {
      status: parsed.rejected ? "protected" : "healthy",
      accepted: parsed.accepted,
      raw,
      ...(parsed.rejected ? { reason: "rejected-items" as const } : {})
    };
  } catch {
    return { status: "protected", accepted: [], raw, reason: "invalid-format" };
  }
}

export function canWriteBookmarkStorage(state: BookmarkStorageState): boolean {
  return state.status === "healthy" || state.status === "missing";
}

/** All current-version tabs coordinate the read/check/write critical section. */
export async function withBookmarkWriteLock<T>(locks: Pick<LockManager, "request"> | undefined, write: () => T): Promise<T> {
  if (!locks) throw new Error("lock-unavailable");
  return locks.request(bookmarkStorageKey, { ifAvailable: true }, lock => {
    if (!lock) throw new Error("lock-busy");
    return write();
  });
}
