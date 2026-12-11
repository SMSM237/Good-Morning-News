import { createClient } from "@supabase/supabase-js";

import { defaultCategoryKeys, normalizeCategoryCounts, type CategoryKey } from "./categories";
import type { DigestStatus } from "./digest";
import { supabasePublishableKey, supabaseUrl } from "./supabase-config";
import type { ArchiveEntry, DigestView, NewsArticle } from "./view-model";

function browserSafeClient() {
  return createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: false },
  });
}

type DigestRow = {
  id: string;
  digest_date: string;
  generated_at: string;
  status: DigestStatus;
  article_count: number;
  category_counts: Partial<Record<CategoryKey, number>>;
  category_keys: CategoryKey[] | null;
};

type ArticleRow = {
  id: string;
  category: CategoryKey;
  rank: number;
  title: string;
  summary: string | null;
  publisher: string;
  source_url: string;
  published_at: string | null;
  thumbnail_url: string | null;
};

async function hydrate(row: DigestRow): Promise<DigestView | null> {
  const supabase = browserSafeClient();
  const { data, error } = await supabase
    .from("articles")
    .select("id,category,rank,title,summary,publisher,source_url,published_at,thumbnail_url")
    .eq("digest_id", row.id)
    .order("category")
    .order("rank");

  if (error) throw new Error("기사 목록을 불러오지 못했습니다.");
  if (!data) return null;

  const articles = (data as ArticleRow[]).map<NewsArticle>((article) => ({
    id: article.id,
    category: article.category,
    rank: article.rank,
    title: article.title,
    summary: article.summary,
    publisher: article.publisher,
    sourceUrl: article.source_url,
    publishedAt: article.published_at,
    thumbnailUrl: article.thumbnail_url,
  }));

  return {
    id: row.id,
    digestDate: row.digest_date,
    generatedAt: row.generated_at,
    status: row.status,
    articleCount: row.article_count,
    categoryCounts: normalizeCategoryCounts(row.category_counts),
    categoryKeys: row.category_keys ?? [...defaultCategoryKeys],
    articles,
    isSample: false,
  };
}

export type LatestDigestResult =
  | { state: "ready"; digest: DigestView }
  | { state: "empty" | "unavailable"; digest: null };

export async function getLatestDigest(): Promise<LatestDigestResult> {
  const supabase = browserSafeClient();
  const { data, error } = await supabase
    .from("digests")
    .select("id,digest_date,generated_at,status,article_count,category_counts,category_keys")
    .not("published_at", "is", null)
    .order("digest_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) return { state: "unavailable", digest: null };
  if (!data) return { state: "empty", digest: null };
  const digest = await hydrate(data as DigestRow);
  return digest
    ? { state: "ready", digest }
    : { state: "unavailable", digest: null };
}

export async function getDigestByDate(date: string): Promise<DigestView | null> {
  const supabase = browserSafeClient();
  const { data, error } = await supabase
    .from("digests")
    .select("id,digest_date,generated_at,status,article_count,category_counts,category_keys")
    .eq("digest_date", date)
    .not("published_at", "is", null)
    .maybeSingle();

  if (error) throw new Error("지정한 날짜의 브리핑을 불러오지 못했습니다.");
  if (!data) return null;
  return hydrate(data as DigestRow);
}

export async function getArchiveEntries(): Promise<ArchiveEntry[]> {
  const supabase = browserSafeClient();
  const { data, error } = await supabase
    .from("digests")
    .select("digest_date,status,article_count")
    .not("published_at", "is", null)
    .order("digest_date", { ascending: false })
    .limit(30);

  if (error) throw new Error("보관 날짜를 불러오지 못했습니다.");
  if (!data) return [];
  return data.map((row) => ({
    digestDate: row.digest_date,
    status: row.status as DigestStatus,
    articleCount: row.article_count,
  }));
}
