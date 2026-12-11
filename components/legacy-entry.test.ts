import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { DigestBoard } from './digest-board';
import DatedDigestPage from '../app/digest/[date]/page';

it('old notification links go directly to latest without a legacy query', async () => {
  await expect(DatedDigestPage({params:Promise.resolve({date:'2026-09-13'})})).rejects.toMatchObject({digest:'NEXT_REDIRECT;replace;/;307;'});
});
it('old saved query does not insert an archive notice above the news', () => {
  const props={digest:null, newsState:'empty' as const,mapClientId:'',previousEdition:'2026-09-13'};
  const html=renderToStaticMarkup(createElement(DigestBoard,props));
  expect(html).not.toContain('legacy-notice');
  expect(html).toContain('오늘의 뉴스');
  expect(html).toContain('게시 대기');
});
