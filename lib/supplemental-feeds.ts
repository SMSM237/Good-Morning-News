import { z } from "zod";
import { automotiveCategoryCatalog, shoppingInterestCatalog, type Feed } from "./briefing-types";
import { canonicalizeSourceUrl } from "./digest";

const url = z.string().max(2048).refine(value => {
  try { const parsed = new URL(value); return ["https:", "http:"].includes(parsed.protocol) && !parsed.username && !parsed.password; } catch { return false; }
}, "HTTP(S) 원문 링크가 필요합니다.");
const schema = z.object({
  kind: z.enum(["automotive", "shopping"]),
  generatedAt: z.iso.datetime({ offset: true }),
  status: z.enum(["ready", "partial"]),
  items: z.array(z.object({
    id: z.string().trim().min(1).max(128), type: z.enum(["automotive", "shopping"]),
    category: z.string().min(1).max(64), title: z.string().trim().min(2).max(500),
    sourceUrl: url, publisher: z.string().trim().min(1).max(200).optional(),
    summary: z.string().trim().min(20).max(800).nullish(),
    publishedAt: z.iso.datetime({ offset: true }).nullable().optional(),
  }).strict()).min(1),
}).strict();

export function parseSupplementalFeed(input: unknown, now = Date.now()): Feed {
  const feed = schema.parse(input);
  if (new TextEncoder().encode(JSON.stringify(feed)).length > 2_000_000 || (feed.kind === 'shopping' && feed.items.length > 80)) throw new Error('피드 요청이 너무 큽니다.');
  if (Date.parse(feed.generatedAt) > now) throw new Error("미래 생성 시각은 허용되지 않습니다.");
  const categories: string[] = (feed.kind === "automotive" ? automotiveCategoryCatalog : shoppingInterestCatalog).map(item => item.key);
  const ids = new Set<string>(), urls = new Set<string>(), titles = new Set<string>();
  const counts = new Map<string, number>();
  for (const item of feed.items) {
    if (item.type !== feed.kind || !categories.includes(item.category)) throw new Error("피드 종류 또는 카테고리가 올바르지 않습니다.");
    const canonical = canonicalizeSourceUrl(item.sourceUrl), title = item.title.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ");
    if (ids.has(item.id) || urls.has(canonical) || titles.has(title)) throw new Error("중복 항목이 포함되어 있습니다.");
    ids.add(item.id); urls.add(canonical); titles.add(title);
    counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    if (item.publishedAt && Date.parse(item.publishedAt) > now) throw new Error("미래 기사 시각은 허용되지 않습니다.");
    if (feed.kind === "automotive" && (!item.publishedAt || !item.publisher)) throw new Error("자동차 기사 출처와 날짜가 필요합니다.");
    if (feed.kind === "shopping" && (item.summary !== undefined || item.publishedAt != null)) throw new Error("쇼핑 발견 항목은 요약 또는 기사 날짜를 포함할 수 없습니다.");
  }
  if (feed.kind === "automotive" && feed.status === "ready" && categories.some(key => (counts.get(key) ?? 0) < 3)) throw new Error("자동차 피드 상태가 올바르지 않습니다.");
  return feed;
}
