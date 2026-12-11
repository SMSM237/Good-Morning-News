import { describe, expect, it } from "vitest";

import {
  assessDigest,
  assertDigestDateWithinArchiveWindow,
  canonicalizeSourceUrl,
  parseDigestPayload,
  retentionCutoff,
} from "./digest";

const categories = [
  "biotechnology",
  "stocks",
  "international_affairs",
  "ai_semiconductors",
  "economy_finance",
  "real_estate",
  "science_space",
  "society_policy",
] as const;

const legacyCategories = categories.slice(0, 3);

function makePayload(articleCount = 10) {
  return {
    digestDate: "2026-08-11",
    generatedAt: "2026-08-11T07:12:00+09:00",
    sourceRunner: "codex-pc-playmcp",
    categoryKeys: [...categories],
    articles: categories.flatMap((category) =>
      Array.from({ length: articleCount }, (_, index) => ({
        category,
        rank: index + 1,
        title: `${category} 기사 ${index + 1}`,
        summary:
          "핵심 내용을 모바일에서 빠르게 파악할 수 있도록 요약한 문장입니다. 중요한 맥락과 영향을 함께 정리했습니다.",
        publisher: "테스트뉴스",
        sourceUrl: `https://news.example.com/${category}/${index + 1}?utm_source=naver`,
        publishedAt: "2026-08-11T06:30:00+09:00",
      })),
    ),
  };
}

describe("parseDigestPayload", () => {
  it("accepts one ranked set of ten articles for all eight configured categories", () => {
    const parsed = parseDigestPayload(makePayload());

    expect(parsed.categoryKeys).toEqual(categories);
    expect(parsed.articles).toHaveLength(80);
    expect(parsed.articles[0]).toMatchObject({
      category: "biotechnology",
      rank: 1,
      title: "biotechnology 기사 1",
    });
  });

  it("rejects duplicate source articles even when tracking parameters differ", () => {
    const payload = makePayload();
    payload.articles[1].sourceUrl =
      "https://news.example.com/biotechnology/1?utm_campaign=morning";

    expect(() => parseDigestPayload(payload)).toThrow(/중복 원문/);
  });

  it("rejects a row that cannot show both a headline and readable summary", () => {
    const payload = makePayload();
    payload.articles[0].summary = "짧음";

    expect(() => parseDigestPayload(payload)).toThrow(/요약/);
  });

  it("accepts a zero-article payload so a failed daily edition can be recorded", () => {
    const payload = makePayload();
    payload.articles = [];

    expect(parseDigestPayload(payload).articles).toEqual([]);
  });

  it("rejects an article from a category that was not declared for that edition", () => {
    const payload = makePayload();
    payload.categoryKeys = payload.categoryKeys.filter((category) => category !== "society_policy");

    expect(() => parseDigestPayload(payload)).toThrow(/수집 대상/);
  });

  it("keeps the original three categories as the default for legacy publisher payloads", () => {
    const payload = makePayload();
    delete (payload as Partial<typeof payload>).categoryKeys;
    payload.articles = payload.articles.filter((article) =>
      legacyCategories.includes(article.category),
    );

    expect(parseDigestPayload(payload).categoryKeys).toEqual(legacyCategories);
  });
});

describe("assessDigest", () => {
  it("marks an eight-category 10-per-category digest complete", () => {
    const assessment = assessDigest(parseDigestPayload(makePayload()));

    expect(assessment.status).toBe("complete");
    expect(assessment.articleCount).toBe(80);
    expect(assessment.categoryCounts).toEqual({
      biotechnology: 10,
      stocks: 10,
      international_affairs: 10,
      ai_semiconductors: 10,
      economy_finance: 10,
      real_estate: 10,
      science_space: 10,
      society_policy: 10,
    });
  });

  it("marks an honest 9-per-category digest partial instead of complete", () => {
    const assessment = assessDigest(parseDigestPayload(makePayload(9)));

    expect(assessment.status).toBe("partial");
    expect(assessment.articleCount).toBe(72);
  });

  it("marks a zero-article edition failed", () => {
    const payload = makePayload();
    payload.articles = [];

    expect(assessDigest(parseDigestPayload(payload))).toEqual({
      status: "failed",
      articleCount: 0,
      categoryCounts: {
        biotechnology: 0,
        stocks: 0,
        international_affairs: 0,
        ai_semiconductors: 0,
        economy_finance: 0,
        real_estate: 0,
        science_space: 0,
        society_policy: 0,
      },
    });
  });
});

describe("archive rules", () => {
  it("normalizes tracking noise before duplicate comparison", () => {
    expect(
      canonicalizeSourceUrl(
        "HTTPS://News.Example.com/path/?utm_source=naver&fbclid=abc&id=4#headline",
      ),
    ).toBe("https://news.example.com/path?id=4");
  });

  it("keeps a 30-date inclusive window ending on the latest digest", () => {
    expect(retentionCutoff("2026-08-11")).toBe("2026-07-13");
  });

  it("rejects dates outside the current 30-day window or after today", () => {
    expect(() => assertDigestDateWithinArchiveWindow("2026-07-12", "2026-08-11")).toThrow(/30일/);
    expect(() => assertDigestDateWithinArchiveWindow("2026-08-12", "2026-08-11")).toThrow(/미래/);
    expect(() => assertDigestDateWithinArchiveWindow("2026-07-13", "2026-08-11")).not.toThrow();
    expect(() => assertDigestDateWithinArchiveWindow("2026-08-11", "2026-08-11")).not.toThrow();
  });
});
