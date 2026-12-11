import { describe, expect, it } from 'vitest';
import { parseDigestPayload } from './digest';
import { parseSupplementalFeed } from './supplemental-feeds';
import { parseBriefingItem } from './browser-state';

const article = {category:'biotechnology',rank:1,title:'임상 연구 결과 발표',publisher:'출처',sourceUrl:'https://news.example.org/one',publishedAt:'2026-10-26T06:00:00+09:00'};
const digest = (row:unknown) => ({digestDate:'2026-10-26',generatedAt:'2026-10-26T07:00:00+09:00',sourceRunner:'local-title',categoryKeys:['biotechnology'],articles:[row]});
describe('title-only ingestion compatibility',()=>{
  it.each([undefined,null])('accepts absent or null legacy summary %s',summary=>{
    expect(parseDigestPayload(digest({...article,summary})).articles[0].title).toBe('임상 연구 결과 발표');
  });
  it('keeps valid legacy summary without requiring it',()=>{
    const summary='기존에 저장되어 있던 충분한 길이의 기사 요약은 그대로 호환됩니다.';
    expect(parseDigestPayload(digest({...article,summary})).articles[0].summary).toBe(summary);
  });
  it.each(['javascript:alert(1)','file:///C:/secret','https://name:pass@example.org/news'])('rejects unsafe original URL %s',sourceUrl=>{
    expect(()=>parseDigestPayload(digest({...article,sourceUrl,summary:'안전한 원문 URL만 허용해야 하는 검증용 기존 요약 문장입니다.'}))).toThrow();
  });
  it('still rejects invalid titles and dates independently of optional summary',()=>{
    expect(()=>parseDigestPayload(digest({...article,title:''}))).toThrow(/제목/);
    expect(()=>parseDigestPayload(digest({...article,publishedAt:'not-a-date'}))).toThrow();
  });
  it.each([undefined,null])('accepts summary-free automotive item %s',summary=>{
    const item={id:'car-1',type:'automotive',category:'new_cars',title:'제조사 신차 출시',publisher:'원문매체',sourceUrl:'https://news.example.org/car',publishedAt:'2026-10-26T06:00:00+09:00',summary};
    expect(parseSupplementalFeed({kind:'automotive',generatedAt:'2026-10-26T07:00:00+09:00',status:'partial',items:[item]}).items[0].title).toBe('제조사 신차 출시');
  });
  it('reads cached rows with null legacy summary without hiding them',()=>{
    expect(parseBriefingItem({id:'n1',type:'news',...article,summary:null})?.title).toBe('임상 연구 결과 발표');
  });
});
