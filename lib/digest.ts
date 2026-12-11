import { z } from "zod";

import {
  articlesPerCategory,
  categoryKeys,
  defaultCategoryKeys,
  maxDigestArticles,
  type CategoryKey,
} from "./categories";

export { categoryKeys, type CategoryKey } from "./categories";
export type DigestStatus = "complete" | "partial" | "failed";

const categorySchema = z.enum(categoryKeys as [CategoryKey, ...CategoryKey[]]);
const articleSchema = z.object({
  category: categorySchema,
  rank: z.number().int().min(1).max(10),
  title: z.string().trim().min(2, "기사 제목이 필요합니다."),
  summary: z
    .string()
    .trim()
    .min(20, "기사 요약은 모바일에서 읽을 수 있는 길이여야 합니다.")
    .max(800, "기사 요약은 800자를 넘을 수 없습니다.")
    .nullish(),
  publisher: z.string().trim().min(1),
  sourceUrl: z.url().max(2048).refine(value => {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
  }, "HTTP(S) 원문 링크가 필요합니다."),
  publishedAt: z.iso.datetime({ offset: true }).nullable().optional(),
  thumbnailUrl: z.url().nullable().optional(),
});

const digestSchema = z.object({
  digestDate: z.iso.date(),
  generatedAt: z.iso.datetime({ offset: true }),
  sourceRunner: z.string().trim().min(1),
  categoryKeys: z
    .array(categorySchema)
    .min(1, "수집 대상 카테고리가 하나 이상 필요합니다.")
    .max(categoryKeys.length)
    .refine((values) => new Set(values).size === values.length, "수집 대상 카테고리가 중복되었습니다.")
    .optional()
    .default([...defaultCategoryKeys]),
  articles: z.array(articleSchema).max(maxDigestArticles),
});

export type DigestArticle = z.infer<typeof articleSchema> & {
  canonicalUrl: string;
};

export type DigestPayload = Omit<z.infer<typeof digestSchema>, "articles"> & {
  articles: DigestArticle[];
};

const trackingKeys = new Set([
  "fbclid",
  "gclid",
  "igshid",
  "mc_cid",
  "mc_eid",
]);

export function canonicalizeSourceUrl(sourceUrl: string): string {
  const url = new URL(sourceUrl);
  url.protocol = url.protocol.toLowerCase();
  url.hostname = url.hostname.toLowerCase();
  url.hash = "";

  for (const key of [...url.searchParams.keys()]) {
    if (key.toLowerCase().startsWith("utm_") || trackingKeys.has(key.toLowerCase())) {
      url.searchParams.delete(key);
    }
  }
  url.searchParams.sort();

  if (url.pathname.length > 1) {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }

  return url.toString().replace(/\?$/, "");
}

export function parseDigestPayload(input: unknown): DigestPayload {
  const parsed = digestSchema.parse(input);
  const ranksByCategory = new Map<CategoryKey, Set<number>>();
  const canonicalUrls = new Set<string>();
  const expectedCategories = new Set(parsed.categoryKeys);

  const articles = parsed.articles.map((article) => {
    if (!expectedCategories.has(article.category)) {
      throw new Error(`${article.category} 카테고리는 이 브리핑의 수집 대상에 포함되지 않았습니다.`);
    }
    const ranks = ranksByCategory.get(article.category) ?? new Set<number>();
    if (ranks.has(article.rank)) {
      throw new Error(`${article.category} 카테고리의 순위 ${article.rank}가 중복되었습니다.`);
    }
    ranks.add(article.rank);
    ranksByCategory.set(article.category, ranks);

    const canonicalUrl = canonicalizeSourceUrl(article.sourceUrl);
    if (canonicalUrls.has(canonicalUrl)) {
      throw new Error(`중복 원문 링크가 포함되어 있습니다: ${canonicalUrl}`);
    }
    canonicalUrls.add(canonicalUrl);

    return { ...article, canonicalUrl };
  });

  return { ...parsed, articles };
}

export function assessDigest(payload: DigestPayload): {
  status: DigestStatus;
  articleCount: number;
  categoryCounts: Record<CategoryKey, number>;
} {
  const categoryCounts: Record<CategoryKey, number> = {
    biotechnology: 0,
    stocks: 0,
    international_affairs: 0,
    ai_semiconductors: 0,
    economy_finance: 0,
    real_estate: 0,
    science_space: 0,
    society_policy: 0,
  };

  for (const article of payload.articles) {
    categoryCounts[article.category] += 1;
  }

  const complete = payload.categoryKeys.every(
    (category) => categoryCounts[category] === articlesPerCategory,
  );
  const failed = payload.articles.length === 0;

  return {
    status: failed ? "failed" : complete ? "complete" : "partial",
    articleCount: payload.articles.length,
    categoryCounts,
  };
}

export function retentionCutoff(latestDigestDate: string): string {
  const date = new Date(`${latestDigestDate}T00:00:00.000Z`);
  if (Number.isNaN(date.valueOf())) {
    throw new Error("유효한 기준 날짜가 필요합니다.");
  }
  date.setUTCDate(date.getUTCDate() - 29);
  return date.toISOString().slice(0, 10);
}

export function assertDigestDateWithinArchiveWindow(
  digestDate: string,
  today: string,
): void {
  const earliest = retentionCutoff(today);

  if (digestDate < earliest) {
    throw new Error("수집 날짜는 현재 날짜 기준 최근 30일 안이어야 합니다.");
  }
  if (digestDate > today) {
    throw new Error("수집 날짜는 현재 날짜보다 미래일 수 없습니다.");
  }
}
