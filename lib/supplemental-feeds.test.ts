import { describe, it, expect } from "vitest";
import { parseSupplementalFeed } from "./supplemental-feeds";

const valid = () => ({ kind:"shopping", generatedAt:"2026-09-07T00:00:00Z", status:"ready", items:[{ id:"one",type:"shopping",category:"digital",title:"무선 키보드",sourceUrl:"https://search.shopping.naver.com/search/all?query=keyboard" }] });
describe("supplemental feed validation",() => {
  it('accepts more than eighty automotive articles and more than five per category',()=>{
    const items=Array.from({length:90},(_,i)=>({id:`auto-${i}`,type:'automotive',category:'new_cars',title:`신차 소식 ${i}`,sourceUrl:`https://example.org/car/${i}`,publishedAt:'2026-09-07T00:00:00Z',publisher:'example.org',summary:'제조사가 새로운 차량의 출시 계획을 발표했습니다. 자세한 제원은 원문에서 확인할 수 있습니다.'}));
    expect(parseSupplementalFeed({kind:'automotive',generatedAt:'2026-09-07T01:00:00Z',status:'partial',items}).items).toHaveLength(90);
  });
  it("accepts rules-based shopping terms without article claims",() => expect(parseSupplementalFeed(valid(),Date.parse("2026-09-07T01:00:00Z")).items).toHaveLength(1));
  it("rejects wrong kind/category and article summaries on shopping",() => {
    const wrong = valid(); wrong.items[0].category="unknown"; expect(() => parseSupplementalFeed(wrong)).toThrow();
    expect(() => parseSupplementalFeed({...valid(),items:[{...valid().items[0],summary:"임의의 제품 인기도 또는 상품 추천 요약은 허용하지 않습니다."}]})).toThrow();
  });
  it("rejects duplicate canonical URL and normalized title",() => {
    const feed=valid(); feed.items.push({...feed.items[0],id:"two",title:"다른 키보드",sourceUrl:feed.items[0].sourceUrl+"&utm_source=test"}); expect(() => parseSupplementalFeed(feed)).toThrow();
  });
  it("rejects future dates, script URLs and unknown fields",() => {
    expect(() => parseSupplementalFeed(valid(),0)).toThrow();
    expect(() => parseSupplementalFeed({...valid(),items:[{...valid().items[0],sourceUrl:"javascript:alert(1)"}]})).toThrow();
    expect(() => parseSupplementalFeed({...valid(),secret:"not allowed"})).toThrow();
  });
  it("requires automotive evidence and honest readiness",() => {
    const item={id:"a",type:"automotive",category:"new_cars",title:"신차 발표",sourceUrl:"https://example.org/a",publishedAt:"2026-09-07T00:00:00Z",publisher:"example.org",summary:"제공된 원문 발췌에서 확인되는 기사 내용입니다. 추가 사실은 포함하지 않습니다."};
    expect(parseSupplementalFeed({kind:"automotive",generatedAt:"2026-09-07T01:00:00Z",status:"partial",items:[item]}).status).toBe("partial");
    expect(() => parseSupplementalFeed({kind:"automotive",generatedAt:"2026-09-07T01:00:00Z",status:"ready",items:[item]})).toThrow();
  });
});
