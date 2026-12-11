import { expect, it } from 'vitest';
import { orderShopping } from './shopping-order';
import type { BriefingItem } from './briefing-types';
const item=(id:string,category:string,title:string):BriefingItem=>({id,type:'shopping',category,title,sourceUrl:`https://blog.naver.com/test/${id}`});
it('interleaves selected interests so the first screen is not just one category',()=>{
  const items=[item('1','digital','키보드'),item('2','digital','이어폰'),item('3','living','수납함'),item('4','hobby','퍼즐'),item('5','beauty','크림')];
  expect(orderShopping(items,{age:'30대',gender:'남성',interests:['digital','living','hobby']}).map(x=>x.id)).toEqual(['1','3','4','2']);
});
it('uses explicit age and gender words only as a local tie breaker, without excluding other reviews',()=>{
  const items=[item('1','fashion','가방 비교'),item('2','fashion','30대 남성 가방 사용기'),item('3','fashion','여성 가방 후기')];
  expect(orderShopping(items,{age:'30대',gender:'남성',interests:['fashion','living','hobby']}).map(x=>x.id)).toEqual(['2','1','3']);
  expect(orderShopping(items,{age:'40대',gender:'직접 밝히지 않음',interests:['fashion','living','hobby']}).map(x=>x.id)).toEqual(['1','2','3']);
});
