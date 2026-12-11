"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PwaControls } from "./pwa-controls";
import { categoryCatalog, categoryMeta, defaultCategoryKeys, type CategoryKey } from "@/lib/categories";
import { buildCategoryPages, categoryPageSize, categoryPreferenceStorageKey, isCompleteCategorySelection, normalizeCategorySelection } from "@/lib/category-preferences";
import { automotiveCategoryCatalog, shoppingInterestCatalog, type BriefingItem, type Feed, type ShoppingInterest } from "@/lib/briefing-types";
import { bookmarkKey, bookmarkPresentation, bookmarkStorageKey, createBookmarkExport, guideShownStorageKey, guideSuppressedStorageKey, mergeBookmarks, parseBookmarkImport, profileStorageKey, snapshotBookmark, type BookmarkSnapshot, type ShoppingProfile } from "@/lib/browser-state";
import { ageOptions, genderOptions, preferencesStorageKey, parsePreferences, parseShoppingProfile, isEmptyProfile, safeReadJson, parseFeed, parseBriefingItem, validDate, categoryLabel, maxBookmarkCount, maxBookmarkImportBytes, vehicleEcoOptions, type VehicleEcoType } from "@/lib/browser-state";
import { inspectStoredBookmarks, canWriteBookmarkStorage, withBookmarkWriteLock, type BookmarkStorageState } from "@/lib/browser-state";
import { GestureGuide } from "./gesture-guide";
import { swipeDestination, swipeOffset } from "@/lib/swipe";
import { orderShopping } from '@/lib/shopping-order';
import type { DigestView } from "@/lib/view-model";
import { MobilityPanel } from "./mobility-panel";
type Pane = "shopping" | "news" | "automotive";
type View = Pane | "bookmarks";
type FR = {
  state: "loading" | "ready" | "error";
  feed: Feed | null;
};
const panes: Pane[] = ["shopping", "news", "automotive"];
const labels: Record<Pane, string> = {
  shopping: "쇼핑",
  news: "뉴스",
  automotive: "자동차"
};
const emptyProfile: ShoppingProfile = {
  age: "",
  gender: "",
  interests: []
};
function Icon({
  n
}: {
  n: "bookmark" | "settings" | "back" | "close";
}) {
  const d = {
    bookmark: "M7 3h10v18l-5-3-5 3V3Z",
    settings: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-6 2 2 3-.4 1.2 2.8L21 8l-1 4 1 4-2.8 1.4L17 20l-3-.4-2 2-2-2-3 .4-1.2-2.6L3 16l1-4-1-4 2.8-1.4L7 4l3 .4 2-2Z",
    back: "m15 5-7 7 7 7",
    close: "m6 6 12 12M18 6 6 18"
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={d[n]} />
  </svg>;
}
const validProfile = (p: ShoppingProfile) => parseShoppingProfile(p) !== null;
let guideShownInMemory = false;
const day = (v?: string | null) => validDate(v) ? new Intl.DateTimeFormat("ko-KR", {
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "long",
  timeZone: "Asia/Seoul"
}).format(new Date(v)) : "업데이트 시간 미상";
const isStale = (value?: string | null) => validDate(value) && new Date(value).toLocaleDateString("en-CA", {
  timeZone: "Asia/Seoul"
}) !== new Date().toLocaleDateString("en-CA", {
  timeZone: "Asia/Seoul"
});
const clock = (v?: string | null) => validDate(v) ? new Intl.DateTimeFormat("ko-KR", {
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Seoul"
}).format(new Date(v)) : "시간 미상";
export function DigestBoard({
  digest,
  newsState,
  mapClientId,
}: {
  digest: DigestView | null;
  newsState: "ready" | "empty" | "unavailable";
  mapClientId: string;
}) {
  const [pane, setPane] = useState<Pane>("news");
  const [view, setView] = useState<View>("news");
  const [cats, setCats] = useState<CategoryKey[]>([...defaultCategoryKeys]);
  const [draftCats, setDraftCats] = useState<CategoryKey[]>([...defaultCategoryKeys]);
  const [newsCat, setNewsCat] = useState<CategoryKey>(defaultCategoryKeys[0]);
  const [categoryPage, setCategoryPage] = useState(0);
  const [profile, setProfile] = useState<ShoppingProfile>(emptyProfile);
  const [draftProfile, setDraftProfile] = useState<ShoppingProfile>(emptyProfile);
  const [displayScale, setDisplayScale] = useState(100);
  const [draftScale, setDraftScale] = useState(100);
  const [vehicleEcoType, setVehicleEcoType] = useState<VehicleEcoType>("none");
  const [draftVehicleEcoType, setDraftVehicleEcoType] = useState<VehicleEcoType>("none");
  const [settings, setSettings] = useState(false);
  const [storageError, setStorageError] = useState("");
  const [validate, setValidate] = useState(false);
  const [guide, setGuide] = useState(false);
  const [paused, setPaused] = useState(false);
  const [marks, setMarks] = useState<BookmarkSnapshot[]>([]);
  const [bookmarkStorageState, setBookmarkStorageState] = useState<BookmarkStorageState | null>(null);
  const bookmarkStorageRef = useRef<BookmarkStorageState>(inspectStoredBookmarks(undefined));
  const [markFilter, setMarkFilter] = useState<"all" | Pane>("all");
  const [undo, setUndo] = useState<BookmarkSnapshot | null>(null);
  const [feeds, setFeeds] = useState<Record<"shopping" | "automotive", FR>>({
    shopping: {
      state: "loading",
      feed: null
    },
    automotive: {
      state: "loading",
      feed: null
    }
  });
  const [shopFilter, setShopFilter] = useState<"all" | ShoppingInterest>("all");
  const [shopLimit, setShopLimit] = useState(20);
  const [autoFilter, setAutoFilter] = useState("all");
  const [preview, setPreview] = useState<{
    accepted: BookmarkSnapshot[];
    rejected: number;
  } | null>(null);
  const [importError, setImportError] = useState(false);
  const touch = useRef<{
    x: number;
    y: number;
    id: number;
    blocked: boolean;
    horizontal: boolean;
    at: number;
    offset: number;
  } | null>(null);
  const slider = useRef<HTMLDivElement>(null);
  const categorySlider = useRef<HTMLDivElement>(null);
  const sliding = useRef<Animation | null>(null);
  const slideGeneration = useRef(0);
  const scrolls = useRef<Record<Pane, number>>({
    shopping: 0,
    news: 0,
    automotive: 0
  });
  const cancelClick = useRef(false);
  const pendingScroll = useRef<number | null>(null);
  const requestId = useRef(0);
  useEffect(() => {
    const read = (key: string) => {
      try {
        return safeReadJson(localStorage, key);
      } catch {
        setStorageError("일부 기기 저장 데이터를 읽지 못했습니다. 뉴스는 계속 읽을 수 있습니다.");
        return null;
      }
    };
    // Each key is isolated: a corrupt profile never hides bookmarks or news settings.
    const rawPreferences = read(preferencesStorageKey);
    const savedPreferences = parsePreferences(rawPreferences);
    const recoverableCategories = rawPreferences && typeof rawPreferences === "object" && "categories" in rawPreferences ? rawPreferences.categories : null;
    const knownCategories = Array.isArray(recoverableCategories) && recoverableCategories.length === 3 && new Set(recoverableCategories).size === 3 && recoverableCategories.every(key => categoryCatalog.some(category => category.key === key));
    const cs = savedPreferences?.categories ?? normalizeCategorySelection(knownCategories ? recoverableCategories : read(categoryPreferenceStorageKey));
    const storedProfile = savedPreferences?.profile ?? parseShoppingProfile(read(profileStorageKey)) ?? emptyProfile;
    setCats(cs);
    setDraftCats(cs);
    setNewsCat(cs[0]);
    setProfile(storedProfile);
    setDraftProfile(storedProfile);
    setDisplayScale(savedPreferences?.displayScale ?? 100);
    setDraftScale(savedPreferences?.displayScale ?? 100);
    setVehicleEcoType(savedPreferences?.vehicleEcoType ?? "none");
    setDraftVehicleEcoType(savedPreferences?.vehicleEcoType ?? "none");
    let restoredBookmarks: BookmarkStorageState;
    try {
      restoredBookmarks = inspectStoredBookmarks(localStorage.getItem(bookmarkStorageKey));
    } catch {
      restoredBookmarks = inspectStoredBookmarks(undefined);
    }
    bookmarkStorageRef.current = restoredBookmarks;
    setBookmarkStorageState(restoredBookmarks);
    setMarks(restoredBookmarks.accepted);
    let shown = guideShownInMemory;
    let suppressed = false;
    try {
      shown ||= !!localStorage.getItem(guideShownStorageKey);
      suppressed = !!localStorage.getItem(guideSuppressedStorageKey);
    } catch {}
    try {
      shown ||= !!sessionStorage.getItem(guideShownStorageKey);
    } catch {}
    if (!shown && !suppressed) {
      setGuide(true);
      guideShownInMemory = true;
      try {
        localStorage.setItem(guideShownStorageKey, "true");
      } catch {
        try {
          sessionStorage.setItem(guideShownStorageKey, "true");
        } catch {}
      }
    }
  }, []);
  useEffect(() => {
    const scale = settings ? draftScale : displayScale;
    document.documentElement.style.fontSize = `${scale}%`;
    document.documentElement.style.setProperty('--ui-scale', String(scale / 100));
    return () => {
      document.documentElement.style.removeProperty('font-size');
      document.documentElement.style.removeProperty('--ui-scale');
    };
  }, [settings, draftScale, displayScale]);
  useLayoutEffect(() => {
    if (slider.current) {
      slider.current.style.transform = `translate3d(${-panes.indexOf(pane) * 100}%,0,0)`;
      slider.current.querySelectorAll<HTMLElement>(".briefing-pane").forEach(el => { el.style.top = "0px"; });
    }
    if (pendingScroll.current !== null) {
      window.scrollTo({
        top: pendingScroll.current,
        behavior: "instant"
      });
      pendingScroll.current = null;
    }
  }, [view]);
  useEffect(() => () => { slideGeneration.current++; sliding.current?.cancel(); }, []);
  useEffect(() => {
    if (!guide || paused || settings || view !== "news") return;
    const id = setTimeout(() => setGuide(false), 8000);
    return () => clearTimeout(id);
  }, [guide, paused, settings, view]);
  async function loadFeeds() {
    const id = ++requestId.current;
    setFeeds(x => ({
      shopping: {
        ...x.shopping,
        state: "loading"
      },
      automotive: {
        ...x.automotive,
        state: "loading"
      }
    }));
    try {
      const response = await fetch("/api/feeds", {
        cache: "no-store"
      });
      const body = await response.json();
      if (!response.ok || body?.ok !== true || !body.feeds || typeof body.feeds !== "object") throw new Error("invalid-feed-response");
      if (id !== requestId.current) return;
      setFeeds(previous => {
        const next = {
          ...previous
        };
        for (const kind of ["shopping", "automotive"] as const) {
          const feed = parseFeed(body.feeds[kind], kind);
          next[kind] = feed && !body.errors?.[kind] ? {
            state: "ready",
            feed
          } : {
            state: "error",
            feed: previous[kind].feed
          };
        }
        return next;
      });
    } catch {
      if (id === requestId.current) setFeeds(x => ({
        shopping: {
          state: "error",
          feed: x.shopping.feed
        },
        automotive: {
          state: "error",
          feed: x.automotive.feed
        }
      }));
    }
  }
  useEffect(() => {
    void loadFeeds();
    return () => {
      requestId.current++;
    };
  }, []);
  function go(p: Pane) {
    slideGeneration.current++;
    sliding.current?.cancel();
    sliding.current = null;
    if (slider.current) {
      delete slider.current.dataset.dragging;
      slider.current.style.transform = `translate3d(${-panes.indexOf(p) * 100}%,0,0)`;
    }
    if (view !== "bookmarks") scrolls.current[pane] = window.scrollY;
    if (view === p) return;
    pendingScroll.current = scrolls.current[p];
    setPane(p);
    setView(p);
  }
  function openBookmarks() {
    slideGeneration.current++;
    sliding.current?.cancel();
    sliding.current = null;
    if (view !== "bookmarks") scrolls.current[pane] = window.scrollY;
    pendingScroll.current = 0;
    setView("bookmarks");
  }
  function pointerDown(e: React.PointerEvent<HTMLElement>) {
    if (!e.isPrimary || touch.current) return;
    cancelClick.current = false;
    const target = e.target as HTMLElement;
    touch.current = {
      x: e.clientX,
      y: e.clientY,
      id: e.pointerId,
      horizontal: false,
      at: performance.now(),
      offset: 0,
      blocked: settings || view === "bookmarks" || !e.isPrimary || e.button !== 0 || !!target.closest("button,input,select,textarea,label,dialog,[role=dialog],.gesture-guide,.news-category-carousel") || e.clientX < 24 || e.clientX > innerWidth - 24
    };
  }
  function pointerMove(e: React.PointerEvent<HTMLElement>) {
    const start = touch.current;
    if (!start || start.blocked || start.id !== e.pointerId) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.horizontal && Math.abs(dy) > 18 && Math.abs(dy) > Math.abs(dx)) {
      start.blocked = true;
      return;
    }
    if (!start.horizontal && Math.abs(dx) > 18 && Math.abs(dx) > Math.abs(dy) * 1.35 && !window.getSelection()?.toString()) {
      start.horizontal = true;
      if (slider.current) {
        const width = slider.current.clientWidth;
        start.offset = new DOMMatrixReadOnly(getComputedStyle(slider.current).transform).m41 + panes.indexOf(pane) * width;
        slideGeneration.current++;
        sliding.current?.cancel();
        sliding.current = null;
        slider.current.querySelectorAll<HTMLElement>(".briefing-pane").forEach(el => {
          if (el.dataset.pane !== pane) el.style.top = `${window.scrollY - scrolls.current[el.dataset.pane as Pane]}px`;
        });
      }
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (start.horizontal && slider.current) {
      e.preventDefault();
      cancelClick.current = true;
      slider.current.dataset.dragging = "true";
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const width = slider.current.clientWidth;
        slider.current.style.transform = `translate3d(${-panes.indexOf(pane) * width + swipeOffset(dx + start.offset, width, panes.indexOf(pane))}px,0,0)`;
      }
    }
  }
  function settleSlide(next: Pane) {
    const el = slider.current;
    const generation = ++slideGeneration.current;
    const end = `translate3d(${-panes.indexOf(next) * 100}%,0,0)`;
    const begin = el ? getComputedStyle(el).transform : end;
    sliding.current?.cancel();
    if (el) delete el.dataset.dragging;
    const finish = () => {
      if (generation !== slideGeneration.current) return;
      if (el) el.style.transform = end;
      sliding.current?.cancel();
      sliding.current = null;
      if (next !== pane) go(next);
    };
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) { finish(); return; }
    sliding.current = el.animate([{transform:begin},{transform:end}], {duration:240,easing:"cubic-bezier(0.32,0.72,0,1)",fill:"forwards"});
    sliding.current.finished.then(finish, () => {});
  }
  function pointerUp(e: React.PointerEvent<HTMLElement>) {
    const start = touch.current;
    if (start?.id !== e.pointerId) return;
    touch.current = null;
    if (!start || !start.horizontal) return;
    const dx = e.clientX - start.x;
    const next = start.blocked || settings || view === "bookmarks" ? pane : panes[swipeDestination(panes.indexOf(pane),dx + start.offset,slider.current?.clientWidth ?? innerWidth,performance.now() - start.at)];
    cancelClick.current = true;
    settleSlide(next);
    setTimeout(() => { cancelClick.current = false; }, 400);
  }
  function openSettings() {
    if (sliding.current || touch.current?.horizontal) {
      touch.current = null;
      go(pane);
    }
    setDraftCats([...cats]);
    setDraftScale(displayScale);
    setDraftVehicleEcoType(vehicleEcoType);
    setDraftProfile({
      ...profile,
      interests: [...profile.interests]
    });
    setValidate(false);
    setSettings(true);
  }
  const dirty = () => JSON.stringify([draftCats, draftProfile, draftScale, draftVehicleEcoType]) !== JSON.stringify([cats, profile, displayScale, vehicleEcoType]);
  function closeSettings() {
    if (dirty() && !confirm("저장하지 않은 변경사항을 버릴까요?")) {
      return false;
    }
    setSettings(false);
    return true;
  }
  async function saveMarks(next: BookmarkSnapshot[]) {
    const expectedRaw = bookmarkStorageRef.current.raw;
    try {
      return await withBookmarkWriteLock(navigator.locks, () => {
        if (bookmarkStorageRef.current.raw !== expectedRaw) {
          setStorageError("직전 변경사항이 반영되었습니다. 다시 시도해 주세요.");
          return false;
        }
        return writeMarks(next);
      });
    } catch {
      setStorageError("다른 탭에서 저장 중이거나 안전한 저장 기능을 사용할 수 없습니다. 최신 브라우저에서 잠시 후 다시 시도해 주세요.");
      return false;
    }
  }
  function writeMarks(next: BookmarkSnapshot[]) {
    // A failed/partial read is not an empty store. This lock is deliberately sticky until reload.
    if (!canWriteBookmarkStorage(bookmarkStorageRef.current)) {
      setStorageError("기존 책갈피 보호 중입니다. 원본 백업을 보관하고 유효한 저장 데이터를 복원한 뒤 새로고침해 주세요.");
      return false;
    }
    let currentStorage: BookmarkStorageState;
    try {
      currentStorage = inspectStoredBookmarks(localStorage.getItem(bookmarkStorageKey));
    } catch {
      currentStorage = inspectStoredBookmarks(undefined);
    }
    if (!canWriteBookmarkStorage(currentStorage) || currentStorage.raw !== bookmarkStorageRef.current.raw) {
      const protectedState: BookmarkStorageState = {
        ...currentStorage,
        status: "protected",
        reason: currentStorage.reason ?? "changed"
      };
      bookmarkStorageRef.current = protectedState;
      setBookmarkStorageState(protectedState);
      setStorageError("책갈피 저장 데이터를 안전하게 확인하지 못해 변경을 중단했습니다. 원본은 덮어쓰지 않았습니다.");
      return false;
    }
    if (next.length > maxBookmarkCount) {
      setStorageError("책갈피는 최대 1,000개까지 저장할 수 있습니다. 기존 항목을 정리한 뒤 다시 시도해 주세요.");
      return false;
    }
    try {
      const serialized = JSON.stringify(createBookmarkExport(next));
      if (new TextEncoder().encode(serialized).length > maxBookmarkImportBytes) {
        setStorageError("책갈피 백업 용량 한도(512KB)에 도달했습니다. 기존 항목을 정리한 뒤 다시 시도해 주세요.");
        return false;
      }
      localStorage.setItem(bookmarkStorageKey, serialized);
      const savedState: BookmarkStorageState = { status: "healthy", raw: serialized, accepted: next };
      bookmarkStorageRef.current = savedState;
      setBookmarkStorageState(savedState);
      setMarks(next);
      setStorageError("");
      return true;
    } catch {
      setStorageError("이 기기에 저장하지 못했습니다. 브라우저 저장 공간이나 사이트 데이터 설정을 확인해 주세요.");
      return false;
    }
  }
  function downloadOriginalBookmarks() {
    const raw = bookmarkStorageRef.current.raw;
    if (raw === null) return;
    // Download original bytes as data, never render source contents as markup.
    const url = URL.createObjectURL(new Blob([raw], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `briefing-bookmarks-original-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function toggleMark(item: BriefingItem) {
    const x = snapshotBookmark(item);
    if (!x) {
      setStorageError("안전한 원문 주소만 저장할 수 있습니다.");
      return;
    }
    const k = bookmarkKey(x);
    const exists = marks.some(b => bookmarkKey(b) === k);
    saveMarks(exists ? marks.filter(b => bookmarkKey(b) !== k) : [x, ...marks]);
  }
  async function removeMark(x: BookmarkSnapshot) {
    if (await saveMarks(marks.filter(b => bookmarkKey(b) !== bookmarkKey(x)))) {
      setUndo(x);
    }
  }
  function saveSettings() {
    setValidate(true);
    if (!isCompleteCategorySelection(draftCats) || !isEmptyProfile(draftProfile) && !validProfile(draftProfile)) return;
    try {
      // One authoritative write makes news/profile commit atomic. Legacy keys are read-only migration inputs.
      localStorage.setItem(preferencesStorageKey, JSON.stringify({
        version: 3,
        categories: draftCats,
        profile: draftProfile,
        displayScale: draftScale,
        vehicleEcoType: draftVehicleEcoType
      }));
      setCats([...draftCats]);
      setCategoryPage(0);
      requestAnimationFrame(() => categorySlider.current?.scrollTo({
        left: 0,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      }));
      setDisplayScale(draftScale);
      setVehicleEcoType(draftVehicleEcoType);
      setProfile({
        ...draftProfile,
        interests: [...draftProfile.interests]
      });
      if (shopFilter !== "all" && !draftProfile.interests.includes(shopFilter)) setShopFilter("all");
      setSettings(false);
      setStorageError("");
    } catch {
      setStorageError("이 기기에 저장하지 못했습니다. 브라우저 저장 공간이나 사이트 데이터 설정을 확인해 주세요.");
    }
  }
  async function confirmImport() {
    if (!preview?.accepted.length) return;
    try {
      if (await saveMarks(mergeBookmarks(marks, preview.accepted))) setPreview(null);
    } catch {
      setStorageError("합친 책갈피가 최대 1,000개를 초과합니다. 기존 항목은 그대로 유지됩니다.");
    }
  }
  async function restoreBookmark() {
    if (!undo) return;
    try {
      if (await saveMarks(mergeBookmarks(marks, [undo]))) setUndo(null);
    } catch {
      setStorageError("책갈피 한도를 초과하여 복구하지 못했습니다.");
    }
  }
  const news = useMemo<BriefingItem[]>(() => digest?.articles.filter(a => a.category === newsCat).map(a => ({
    id: a.id,
    type: "news",
    category: a.category,
    title: a.title,
    summary: a.summary,
    publisher: a.publisher,
    sourceUrl: a.sourceUrl,
    publishedAt: a.publishedAt
  })) ?? [], [digest, newsCat]);
  const categoryPages = useMemo(() => buildCategoryPages(cats), [cats]);
  function updateCategoryPage() {
    const element = categorySlider.current;
    if (!element || element.clientWidth <= 0) return;
    setCategoryPage(Math.min(categoryPages.length - 1, Math.max(0, Math.round(element.scrollLeft / element.clientWidth))));
  }
  const shop = useMemo(() => orderShopping((feeds.shopping.feed?.items ?? []).filter(i => !/^(?:search\.)?shopping\.naver\.com$/.test(new URL(i.sourceUrl).hostname)), profile), [feeds.shopping.feed, profile]);
  const filteredShop = shop.filter(i => shopFilter === 'all' || i.category === shopFilter);
  useEffect(() => { setShopLimit(20); }, [shopFilter, profile, feeds.shopping.feed?.generatedAt]);
  const auto = feeds.automotive.feed?.items ?? [];
  const bookmarkItems = useMemo<BriefingItem[]>(() => [
    ...(digest?.articles.map(a => ({ ...a, type: "news" as const })) ?? []),
    ...(feeds.shopping.feed?.items ?? []),
    ...(feeds.automotive.feed?.items ?? []),
  ], [digest, feeds.shopping.feed, feeds.automotive.feed]);
  const shown = marks.filter(b => markFilter === "all" || b.type === markFilter);
  function Stories({
    items,
    shopping = false
  }: {
    items: BriefingItem[];
    shopping?: boolean;
  }) {
    return <div className="story-list">{items.map(raw => {
        const item = parseBriefingItem(raw);
        if (!item) return null;
        const snap = snapshotBookmark(item);
        const saved = !!snap && marks.some(b => bookmarkKey(b) === bookmarkKey(snap));
        return <article className="story" key={`${item.type}-${item.id}`}>
          <button className={saved ? "save is-saved" : "save"} onClick={() => toggleMark(item)} aria-label={saved ? `${item.title} 저장 해제` : `${item.title} 저장`}>
            <Icon n="bookmark" />
          </button>
          <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer">
            <span className="story-category">{categoryLabel(item.type, item.category)}</span>
            <h3>{item.title}</h3>
            <footer>
              <span>{item.publisher || (shopping ? "로컬 규칙 기반 키워드" : "출처 미상")}{item.publishedAt ? ` · ${clock(item.publishedAt)}` : ""}</span>
              <strong>원문 보기 ↗</strong>
            </footer>
          </a>
        </article>;
      })}</div>;
  }
  function Failed({
    kind
  }: {
    kind: "shopping" | "automotive";
  }) {
    const f = feeds[kind];
    return <div className="state-box">
      <h2>목록을 새로 불러오지 못했습니다</h2>
      <p>{f.feed ? `마지막 성공 업데이트 ${clock(f.feed.generatedAt)} 목록을 표시합니다.` : "현재 사용할 수 있는 수집 목록이 없습니다."}</p>
      <button onClick={() => void loadFeeds()}>다시 시도</button>
    </div>;
  }
  return <main className="briefing-shell" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={e => {
    if (touch.current?.id !== e.pointerId) return;
    if (touch.current?.horizontal) settleSlide(pane);
    touch.current = null;
  }} onClickCapture={e => {
    if (cancelClick.current && e.detail !== 0) {
      e.preventDefault();
      e.stopPropagation();
      cancelClick.current = false;
    }
  }}>
    <header className="topbar">
      <button className="brand" onClick={openSettings}>
        <img src="/icons/app-icon-v3.svg" alt="" />
        <strong>오늘의 브리핑</strong>
      </button>
      <div className="top-actions">
        <button onClick={openBookmarks} aria-label="책갈피 열기">
          <Icon n="bookmark" />
        </button>
        <button onClick={openSettings} aria-label="설정 열기">
          <Icon n="settings" />
        </button>
      </div>
    </header>
    {view !== "bookmarks" && <nav className="pane-tabs" aria-label="브리핑 섹션">{panes.map(p => <button key={p} aria-current={pane === p ? "page" : undefined} onClick={() => go(p)}>{labels[p]}</button>)}</nav>}
    {storageError && <aside className="error-notice" role="status">{storageError}</aside>}
    {bookmarkStorageState?.status === "protected" && <aside className="error-notice" role="status">
      기존 책갈피를 보호하기 위해 저장·삭제·되돌리기·가져오기 적용을 잠갔습니다. 읽을 수 있는 항목만 표시합니다.
      설정의 책갈피 백업에서 원본을 보관해 주세요. 유효한 저장 데이터를 별도로 복원한 뒤 새로고침하기 전에는 잠금이 해제되지 않습니다.
    </aside>}
    {view !== "bookmarks" && <div className="briefing-viewport"><div className="briefing-slider" ref={slider} style={{transform:`translate3d(${-panes.indexOf(pane) * 100}%,0,0)`}}>
    <div className="briefing-pane" data-pane="news" data-active={pane === "news"} inert={pane !== "news"} aria-hidden={pane !== "news"} style={{left:"100%"}}>
      {guide && <GestureGuide onPause={setPaused} onClose={() => setGuide(false)} onSuppress={() => {
        try {
          localStorage.setItem(guideSuppressedStorageKey, "true");
          setGuide(false);
        } catch {
          setStorageError("안내 숨김 설정을 저장하지 못했습니다.");
        }
      }} />}
      <section className="page-heading">
        <h1>오늘의 뉴스</h1>
        <time>{day(digest?.digestDate)}</time>
      </section>
      <div className="edition-meta">
        <span className="status-chip" data-state={newsState} role="status">{newsState === "empty" ? "게시 대기" : newsState === "unavailable" ? "불러오기 실패" : digest?.isSample ? "샘플 화면" : digest?.status === "partial" ? "일부 수집" : digest?.status === "failed" ? "수집 실패" : isStale(digest?.generatedAt) ? "이전 게시 브리핑" : "게시된 브리핑"}</span>
        {digest && <p className="provenance">실제 업데이트 {clock(digest.generatedAt)}</p>}
      </div>
      <nav className="news-category-carousel" aria-label="뉴스 카테고리">
        <div className="news-category-pages" ref={categorySlider} onScroll={updateCategoryPage}>
          {categoryPages.map((page, pageIndex) => <div className="filter-tabs news-category-page" role="group" aria-label={`${pageIndex + 1} / ${categoryPages.length}`} key={pageIndex}>
            {page.map(k => <button key={k} aria-pressed={newsCat === k} onClick={() => setNewsCat(k)}>{categoryMeta[k].shortLabel}</button>)}
            {Array.from({ length: categoryPageSize - page.length }, (_, index) => <span className="category-placeholder" aria-hidden="true" key={`empty-${index}`} />)}
          </div>)}
        </div>
        <p className="category-page-status"><span>선택한 3개 우선 · 옆으로 넘겨 전체 보기</span><span aria-label={`${categoryPage + 1} / ${categoryPages.length} 페이지`}>{categoryPage + 1} / {categoryPages.length}</span></p>
      </nav>
      {newsState !== "ready" ? <div className="state-box">
        <h2>{newsState === "empty" ? "첫 브리핑을 기다리고 있습니다" : "뉴스 목록을 불러올 수 없습니다"}</h2>
        <p>{newsState === "empty" ? "첫 게시가 완료되면 이곳에 뉴스가 표시됩니다." : "잠시 후 새로고침해 주세요. 다른 탭과 기기 기능은 계속 사용할 수 있습니다."}</p>
      </div> : !digest?.categoryKeys.includes(newsCat) ? <div className="state-box">
        <h2>아직 수집하지 않은 카테고리입니다</h2>
        <p>이 카테고리가 포함된 다음 브리핑부터 확인할 수 있습니다.</p>
      </div> : <>{news.length ? <Stories items={news} /> : <div className="state-box">
          <h2>수집된 소식이 없습니다</h2>
        </div>}</>}
    </div>
    <div className="briefing-pane" data-pane="shopping" data-active={pane === "shopping"} inert={pane !== "shopping"} aria-hidden={pane !== "shopping"} style={{left:"0%"}}>
      <section className="page-heading">
        <h1>나의 쇼핑 탐색</h1>
        <time>{clock(feeds.shopping.feed?.generatedAt)}{isStale(feeds.shopping.feed?.generatedAt) ? " · 이전 목록" : ""}</time>
      </section>
      {validProfile(profile) ? <>
        <div className="profile-line">
          <span>{profile.age} · {profile.gender}</span>
          <button onClick={openSettings}>관심사 변경</button>
        </div>
        <nav className="auto-filters" aria-label="쇼핑 관심사">
          <button aria-pressed={shopFilter === "all"} onClick={() => setShopFilter("all")}>전체</button>
          {profile.interests.map(k => <button key={k} aria-pressed={shopFilter === k} onClick={() => setShopFilter(k)}>{shoppingInterestCatalog.find(x => x.key === k)?.label}</button>)}
        </nav>
        {feeds.shopping.state === "loading" && <p className="provenance" role="status">쇼핑 목록을 불러오는 중입니다.</p>}
        {feeds.shopping.state === "error" && <Failed kind="shopping" />}
        {feeds.shopping.feed?.status === "partial" && <p className="provenance">일부 관심사 글만 수집되었습니다.</p>}
        <p className="provenance">후기·비교 글 {filteredShop.length}개 · 광고·협찬이 포함될 수 있습니다. 검증된 상품 추천이나 가격 목록이 아닙니다.</p>
        <details className="shopping-method"><summary>탐색 순서는 어떻게 정하나요?</summary><p>관심사를 우선하고, 제목에 연령·성별 표현이 있는 글을 이 기기에서 조금 먼저 보여줍니다. 수집 시 데이터랩 검색 관심도 자료가 있으면 검색 주제 순서에 보조 반영합니다. 데이터가 없으면 기본 수집 순서를 사용합니다. 개인정보는 전송하지 않으며 구매 순위나 개인별 적합도를 뜻하지 않습니다.</p></details>
        {filteredShop.length ? <><Stories shopping items={filteredShop.slice(0,shopLimit)} />{filteredShop.length > shopLimit && <button className="shop-more" onClick={() => setShopLimit(n => n+20)}>더 보기 · {filteredShop.length-shopLimit}개 남음</button>}</> : feeds.shopping.state !== 'loading' && <div className="state-box"><h2>아직 수집된 후기·비교 글이 없습니다</h2><p>다음 수집 후 표시됩니다. 다른 관심사도 확인해 보세요.</p></div>}
      </> : <div className="state-box">
        <h2>쇼핑 관심사를 먼저 설정해 주세요</h2>
        <p>연령대, 성별과 관심 카테고리 3~5개를 선택하면 탐색 목록을 볼 수 있습니다.</p>
        <button onClick={openSettings}>관심사 설정</button>
      </div>}
    </div>
    <div className="briefing-pane" data-pane="automotive" data-active={pane === "automotive"} inert={pane !== "automotive"} aria-hidden={pane !== "automotive"} style={{left:"200%"}}>
      <MobilityPanel mapClientId={mapClientId} vehicleEcoType={vehicleEcoType} />
      <section className="page-heading">
        <h1>자동차 소식</h1>
        <time>{clock(feeds.automotive.feed?.generatedAt)}{isStale(feeds.automotive.feed?.generatedAt) ? " · 이전 목록" : ""}</time>
      </section>
      <nav className="auto-filters" aria-label="자동차 카테고리">
        <button aria-pressed={autoFilter === "all"} onClick={() => setAutoFilter("all")}>전체</button>
        {automotiveCategoryCatalog.map(c => <button key={c.key} aria-pressed={autoFilter === c.key} onClick={() => setAutoFilter(c.key)}>{c.label}</button>)}
      </nav>
      {feeds.automotive.state === "loading" && <p className="provenance" role="status">자동차 목록을 불러오는 중입니다.</p>}
      {feeds.automotive.state === "error" && <Failed kind="automotive" />}
      {feeds.automotive.feed?.status === "partial" && <p className="provenance">일부 소식만 수집되었습니다.</p>}
      {auto.filter(i => autoFilter === "all" || i.category === autoFilter).length ? <Stories items={auto.filter(i => autoFilter === "all" || i.category === autoFilter)} /> : feeds.automotive.state === "ready" && <div className="state-box">
        <h2>선택한 분류에 수집된 소식이 없습니다</h2>
        <p>다음 수집 후 다시 확인해 주세요.</p>
      </div>}
    </div>
    </div></div>}
    {view === "bookmarks" && <>
      <header className="subhead">
        <button onClick={() => go(pane)} aria-label="이전 브리핑으로 돌아가기">
          <Icon n="back" />
        </button>
        <strong>책갈피</strong>
      </header>
      <section className="page-heading">
        <div>
          <h1>다시 읽고 싶은 소식</h1>
          <p>이 기기에 저장한 {marks.length}개 항목</p>
          <p className="bookmark-help">원문 주소를 저장합니다. 제목은 현재 브리핑에 있는 동안만 표시됩니다.</p>
        </div>
      </section>
      <nav className="filter-tabs four" aria-label="책갈피 종류">
        <button aria-pressed={markFilter === "all"} onClick={() => setMarkFilter("all")}>전체 {marks.length}</button>
        {panes.map(p => <button key={p} aria-pressed={markFilter === p} onClick={() => setMarkFilter(p)}>{labels[p]} {marks.filter(b => b.type === p).length}</button>)}
      </nav>
      {shown.length ? <div className="story-list">{shown.map(item => {
        const display = bookmarkPresentation(item, bookmarkItems);
        return <article className="story" key={bookmarkKey(item)}>
          <button className="save is-saved text" onClick={() => removeMark(item)} aria-label={`${display.title} 저장 해제`}>저장 해제</button>
          <a href={item.canonicalUrl} target="_blank" rel="noopener noreferrer">
            <span className="story-category">{labels[item.type as Pane]} · {display.category}</span>
            <h3>{display.title}</h3>
            <p className="bookmark-url">{display.urlLabel}</p>
            <footer>
              <span>{new Intl.DateTimeFormat("ko-KR", {
                  month: "long",
                  day: "numeric"
                }).format(new Date(item.savedAt))} 저장</span>
              <strong>원문 보기 ↗</strong>
            </footer>
          </a>
        </article>;
      })}</div> : <div className="state-box">
        <h2>아직 저장한 소식이 없습니다</h2>
        <p>목록의 책갈피 버튼으로 저장해 보세요.</p>
        <button onClick={() => go("news")}>뉴스로 돌아가기</button>
      </div>}
      {undo && <div className="undo">저장을 해제했습니다. <button onClick={restoreBookmark}>되돌리기</button></div>}
    </>}
    <PwaControls settingsOpen={settings} onCloseSettings={closeSettings} settingsFooter={<>
      {storageError && <p className="field-error" role="status">{storageError}</p>}
      <button className="settings-save" onClick={saveSettings}>변경사항 저장</button>
    </>} settingsContent={<div className="device-settings">
      <section className="display-settings">
        <div className="scale-heading"><h3><label htmlFor="display-scale">화면 배율</label></h3><output htmlFor="display-scale">{draftScale}%</output></div>
        <p id="display-scale-help">80~120% 범위에서 1% 단위로 조절합니다. 아래 저장 버튼을 눌러 이 기기에 적용하세요.</p>
        <input id="display-scale" type="range" min="80" max="120" step="1" value={draftScale} aria-describedby="display-scale-help" aria-valuetext={`${draftScale}%`} onChange={e => setDraftScale(Number(e.target.value))} />
        <div className="scale-presets"><button onClick={() => setDraftScale(80)}>작게 80%</button><button onClick={() => setDraftScale(100)}>기본 100%</button><button onClick={() => setDraftScale(120)}>크게 120%</button></div>
      </section>
      <section>
        <h3>1. 뉴스 관심사 <small>3개 선택</small></h3>
        <span>{draftCats.length} / 3</span>
        <div className="choice-grid">{categoryCatalog.map(c => <button key={c.key} aria-pressed={draftCats.includes(c.key)} onClick={() => setDraftCats(x => x.includes(c.key) ? x.filter(v => v !== c.key) : x.length < 3 ? [...x, c.key] : x)}>{c.shortLabel}</button>)}</div>
        {validate && !isCompleteCategorySelection(draftCats) && <p className="field-error">뉴스 카테고리를 정확히 3개 선택해 주세요.</p>}
      </section>
      <section>
        <h3>2. 쇼핑 맞춤 설정</h3>
        <p>뉴스만 이용하면 비워 두셔도 됩니다. 쇼핑 탐색에는 모든 항목이 필요합니다.</p>
        <div className="select-row">
          <label>연령대 *<select value={draftProfile.age} onChange={e => setDraftProfile({
              ...draftProfile,
              age: e.target.value
            })}>
              <option value="">선택</option>
              {ageOptions.map(x => <option key={x}>{x}</option>)}
            </select>{validate && !isEmptyProfile(draftProfile) && !draftProfile.age && <small className="field-error">연령대를 선택해 주세요</small>}</label>
          <label>성별 *<select value={draftProfile.gender} onChange={e => setDraftProfile({
              ...draftProfile,
              gender: e.target.value
            })}>
              <option value="">선택</option>
              {genderOptions.map(x => <option key={x}>{x}</option>)}
            </select>{validate && !isEmptyProfile(draftProfile) && !draftProfile.gender && <small className="field-error">성별을 선택해 주세요</small>}</label>
        </div>
        <h4>관심 카테고리 · 3~5개 선택 <span>{draftProfile.interests.length} / 5</span></h4>
        <div className="choice-grid">{shoppingInterestCatalog.map(c => <button key={c.key} aria-pressed={draftProfile.interests.includes(c.key)} onClick={() => setDraftProfile(p => ({
            ...p,
            interests: p.interests.includes(c.key) ? p.interests.filter(x => x !== c.key) : p.interests.length < 5 ? [...p.interests, c.key] : p.interests
          }))}>{c.label}</button>)}</div>
        {validate && !isEmptyProfile(draftProfile) && (draftProfile.interests.length < 3 || draftProfile.interests.length > 5) && <p className="field-error">관심 카테고리를 3~5개 선택해 주세요</p>}
      </section>
      <section>
        <h3>3. 차량 할인 설정</h3>
        <p>주차장 감면 대상 확인에 참고합니다. 시설마다 적용 조건이 달라 예상 할인액은 계산하지 않습니다.</p>
        <div className="choice-grid eco-choice-grid">{vehicleEcoOptions.map(option => <button key={option.value} aria-pressed={draftVehicleEcoType === option.value} onClick={() => setDraftVehicleEcoType(option.value)}>{option.label}</button>)}</div>
      </section>
      <section>
        <h3>책갈피 백업</h3>
        <p>주소·저장 시각·탭 구분만 내보냅니다. 이전 형식도 원문 링크를 유지해 가져옵니다.</p>
        {bookmarkStorageState?.status === "protected" && <div className="import-message">
          <p>아래 일반 내보내기는 읽을 수 있는 항목만 포함하며 전체 원본 백업이 아닙니다. 원본 백업을 내려받아도 보호 잠금은 유지됩니다.</p>
          {bookmarkStorageState.raw !== null ? <button onClick={downloadOriginalBookmarks}>손상된 저장 데이터 원본 백업 다운로드</button> : <p>저장소 접근이 거부되어 원본을 읽을 수 없습니다. 접근을 복구한 뒤 새로고침하여 다시 확인해 주세요.</p>}
        </div>}
        <div className="backup-actions">
          <button onClick={() => {
            const blob = new Blob([JSON.stringify(createBookmarkExport(marks))], {
              type: "application/json"
            });
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = `briefing-bookmarks-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(a.href);
          }}>내보내기</button>
          <label className="file-button">가져오기<input type="file" accept="application/json,.json" onChange={async e => {
              const f = e.target.files?.[0];
              if (!f) return;
              e.target.value = "";
              try {
                if (f.size > maxBookmarkImportBytes) throw new Error("file-too-large");
                setPreview(parseBookmarkImport(await f.text()));
                setImportError(false);
              } catch {
                setPreview(null);
                setImportError(true);
              }
            }} /></label>
        </div>
        {importError && <div className="import-message">
          <b>책갈피 파일을 읽을 수 없습니다</b>
          <p>이 앱에서 내보낸 JSON 파일인지 확인해 주세요. 기존 책갈피는 그대로 유지됩니다.</p>
        </div>}
        {preview && <div className="import-message">
          <b>가져오기 미리보기</b>
          <p>유효 {preview.accepted.length}개 · 제외 {preview.rejected}개. 기존 항목과 합칩니다.</p>
          <button disabled={!preview.accepted.length} onClick={confirmImport}>합치기 확인</button>
          <button onClick={() => setPreview(null)}>취소</button>
        </div>}
      </section>
      <button className="guide-replay" onClick={() => {
        if (closeSettings()) {
          go("news");
          setPaused(false);
          setGuide(true);
        }
      }}>화면 이동 안내 다시 보기</button>
    </div>} />
  </main>;
}
