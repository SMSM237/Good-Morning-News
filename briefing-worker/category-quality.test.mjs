import test from 'node:test';
import assert from 'node:assert/strict';
import {parseJudgments,routeExplicitCharging,deterministicJudgment,subjectAllowed} from './judge.mjs';

const article=(id,title,extra={})=>({id,title,sourceId:'source',sourceUrl:`https://news.example/${id}`,publisher:'매체',publishedAt:'2026-10-27T00:00:00Z',excerpt:'',categoryHints:[],kindHint:null,...extra});
const judged=(item,category)=>parseJudgments(JSON.stringify({items:[{id:item.id,accepted:true,category,reason:'fixture'}]}),[item])[0];
const old=(item,category,kind='news')=>routeExplicitCharging({...item,accepted:true,category,kind});

test('rail tourism mentioning only a train vehicle in the body is not a car event',()=>{
 const item=article('rail','와인엑스포 관람에 지역 관광까지…11월6일 대전 기차여행',{excerpt:'코레일 관광 상품이다. 기차 차량으로 이동한다.'});
 assert.equal(judged(item,'events').accepted,false);
 assert.equal(subjectAllowed({...item,kind:'automotive',category:'events'},'events'),false);
 const car=article('charger','기차역 주차장에 전기차 충전소 신설',{excerpt:'역 주변 이동 시설을 개선한다.'});
 assert.equal(judged(car,'ev_charging').accepted,true);
});
test('a house fire response is society, not property market, for both new and existing decisions',()=>{
 const item=article('fire','논산 취암동 단독주택 불…15분 만에 진화');
 assert.equal(judged(item,'real_estate').category,'society_policy');
 assert.equal(old(item,'real_estate').category,'society_policy');
 const market=article('market','아파트 화재 이후 재건축 시장 전망과 집값 변화');
 assert.equal(judged(market,'real_estate').category,'real_estate');
});
test('race results classified as industry are routed to motorsport including explicit-rule fallback',()=>{
 for(const title of ['현대자동차 더 뉴 아반떼 N TCR, 2026 TCR 월드 투어 7라운드 우승','금호 SLM 이창욱, 2026 슈퍼레이스 챔피언 등극']){
  const item=article('race',title,{kindHint:'automotive'});
  assert.equal(judged(item,'industry').category,'motorsport');
  assert.equal(old(item,'industry','automotive').category,'motorsport');
  assert.equal(deterministicJudgment(item).category,'motorsport');
 }
 const supplier=article('supplier','금호타이어, 슈퍼레이스 경기용 신제품 타이어 공급',{kindHint:'automotive'});
 assert.equal(judged(supplier,'industry').category,'industry');
});
test('a company expanding overseas duty-free sales is not international politics',()=>{
 const item=article('sales','"싱가포르 이어 일본·베트남까지"…화요, 글로벌 면세망 넓힌다');
 assert.equal(judged(item,'international_affairs').accepted,false);
 assert.equal(subjectAllowed({...item,accepted:true,category:'international_affairs'},'international_affairs'),false);
 const diplomacy=article('diplomacy','한국·일본 정상, 면세점 판매망 규제완화 외교 합의');
 assert.equal(judged(diplomacy,'international_affairs').accepted,true);
});
test('Volkswagen Golf GTI automobile news is not mistaken for a golf tournament',()=>{
 const model=article('gti','폭스바겐, 골프 GTI 50주년 기념 히스토리북 발간',{kindHint:'automotive'});
 assert.equal(judged(model,'industry').accepted,true);
 const golf=article('golf','BMW, 4만명 갤러리 모인 레이디스 골프 챔피언십 폐막',{kindHint:'automotive'});
 assert.equal(judged(golf,'events').accepted,false);
});
test('explicit vehicle V2X and C-ITS security survives a no-matching-subject model error',()=>{
 const item=article('v2x','아우토크립트, ITS 세계총회서 C-ITS 보안 구축 소개',{kindHint:'automotive',excerpt:'차량사물통신(V2X) 보안 솔루션과 자동차 사이버보안 검증 기술을 소개했다.'});
 const decision=parseJudgments(JSON.stringify({items:[{id:item.id,accepted:false,category:null,reason:'no matching subject',duplicateOf:null}]}),[item])[0];
 assert.deepEqual({accepted:decision.accepted,kind:decision.kind,category:decision.category},{accepted:true,kind:'automotive',category:'industry'});
});
test('vehicle V2X rescue does not resurrect duplicates, advertisements or ambiguous rail systems',()=>{
 const item=article('v2x','차량용 V2X 사이버보안 구축',{excerpt:'자동차 차량사물통신(V2X) 보안 솔루션'});
 const parse=(candidate,reason,duplicateOf=null,context=[])=>parseJudgments(JSON.stringify({items:[{id:candidate.id,accepted:false,category:null,reason,duplicateOf}]}),[candidate],context)[0];
 assert.equal(parse(item,'duplicate','prior',[{id:'prior',accepted:true}]).accepted,false);
 assert.equal(parse({...item,title:'[AD] 차량용 V2X 사이버보안 구축'},'no matching subject').accepted,false);
 assert.equal(parse(article('rail','철도 C-ITS 신호 시스템',{excerpt:'열차 차량 통신망 보안 솔루션'}),'no matching subject').accepted,false);
 assert.equal(parse(article('rail-v2x','철도 차량용 V2X 보안 구축',{excerpt:'열차 간 통신 보안 솔루션'}),'no matching subject').accepted,false);
 assert.equal(parse(article('vague','C-ITS 보안 구축 발표',{excerpt:'모바일 통신 보안 솔루션'}),'no matching subject').accepted,false);
});
test('explicit vehicle V2X security is recognized in the local fallback without a source hint',()=>{
 const item=article('v2x','차량용 V2X 사이버보안 구축',{excerpt:'자동차 차량사물통신(V2X) 보안 솔루션'});
 const result=deterministicJudgment(item);
 assert.deepEqual({accepted:result.accepted,kind:result.kind,category:result.category},{accepted:true,kind:'automotive',category:'industry'});
});
