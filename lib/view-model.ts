import type { CategoryKey, DigestStatus } from "./digest";

export type NewsArticle = {
  id: string;
  category: CategoryKey;
  rank: number;
  title: string;
  summary?: string | null;
  publisher: string;
  sourceUrl: string;
  publishedAt: string | null;
  thumbnailUrl: string | null;
};

export type DigestView = {
  id: string;
  digestDate: string;
  generatedAt: string;
  status: DigestStatus;
  articleCount: number;
  categoryCounts: Record<CategoryKey, number>;
  categoryKeys: CategoryKey[];
  articles: NewsArticle[];
  isSample: boolean;
};

export type ArchiveEntry = {
  digestDate: string;
  status: DigestStatus;
  articleCount: number;
};
