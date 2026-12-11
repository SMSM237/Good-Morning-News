import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DigestBoard } from './digest-board';
import type { DigestView } from '../lib/view-model';

const currentDigest = (summary: unknown): DigestView => ({
  id: 'digest-title-first',
  digestDate: '2026-10-26',
  generatedAt: '2026-10-26T06:30:00+09:00',
  status: 'partial',
  articleCount: 2,
  categoryCounts: { biotechnology: 2, stocks: 0, international_affairs: 0, ai_semiconductors: 0, economy_finance: 0, real_estate: 0, science_space: 0, society_policy: 0 },
  categoryKeys: ['biotechnology'],
  articles: [
    { id: 'publisher-first', category: 'biotechnology', rank: 1, title: '임상 결과 발표, 새로운 치료 후보 확인', summary, publisher: '실제 매체 A', sourceUrl: 'https://example.com/clinical-result', publishedAt: '2026-10-26T06:20:00+09:00', thumbnailUrl: null },
    { id: 'publisher-second', category: 'biotechnology', rank: 2, title: '바이오 기업, 후속 연구 일정 공개', publisher: '실제 매체 B', sourceUrl: 'https://example.org/research-timeline', publishedAt: '2026-10-26T06:10:00+09:00', thumbnailUrl: null },
  ],
  isSample: false,
} as DigestView);

const renderNews = (digest: DigestView | null, newsState: 'ready' | 'empty' | 'unavailable') =>
  renderToStaticMarkup(createElement(DigestBoard, { digest, newsState, mapClientId: '' }));

describe('title-first news reading', () => {
  it('shows publisher titles, original links and independent bookmark controls without legacy summaries', () => {
    const html = renderNews(currentDigest('이전 버전에서 저장한 요약 문장은 제목 전용 목록에 노출하지 않습니다.'), 'ready');
    expect(html).toContain('임상 결과 발표, 새로운 치료 후보 확인');
    expect(html).toContain('바이오 기업, 후속 연구 일정 공개');
    expect(html).toContain('href="https://example.com/clinical-result"');
    expect(html).toContain('실제 매체 A');
    expect(html).toContain('aria-label="임상 결과 발표, 새로운 치료 후보 확인 저장"');
    expect(html).not.toContain('이전 버전에서 저장한 요약 문장은');
  });

  it.each([undefined, null])('keeps title-only rows readable when legacy summary is %s', (summary) => {
    const html = renderNews(currentDigest(summary), 'ready');
    expect(html).toContain('임상 결과 발표, 새로운 치료 후보 확인');
    expect(html).toContain('href="https://example.org/research-timeline"');
    expect(html).not.toContain('뉴스 목록을 불러올 수 없습니다');
  });

  it('does not describe an unavailable service as waiting for first publication', () => {
    const unavailable = renderNews(null, 'unavailable');
    expect(unavailable).toContain('뉴스 목록을 불러올 수 없습니다');
    expect(unavailable).not.toContain('게시 대기');
    expect(renderNews(null, 'empty')).toContain('게시 대기');
  });
});
