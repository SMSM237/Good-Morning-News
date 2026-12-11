import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from './store.mjs';
import {collectEdition} from './pipeline.mjs';
import {judgmentVersion} from './config.mjs';
const date='2026-10-27',now=Date.parse('2026-10-27T00:00:00Z');
const article=(id,title)=>({id,title,sourceId:'fixture',publisher:'테스트 매체',sourceUrl:`https://example.com/${id}`,publishedAt:'2026-10-26T23:00:00Z',excerpt:'',categoryHints:[]});
test('actual collector supplies each candidate a relevant previously accepted article',async()=>{
 const store=new Store(join(await mkdtemp(join(tmpdir(),'context-integration-')),'state.sqlite'));
 try{
  const batch=[article('a','한미약품, 체중관리 건기식 에피슬림 3종 출시'),article('b','반도체 수출 호조 3분기 GDP 1% 깜짝 성장'),article('c','보로노이 ESMO서 VRN11 1상 공개'),article('d','우주 사업자 방산공제조합 이용 우주청 적극행정 최우수')];
  const prior=[article('p1','비만 관리 진심 한미 건기식 에피슬림 출시'),article('p2','3분기 한국경제 1% 깜짝 성장'),article('p3','보로노이 ESMO서 폐암 치료제 임상 결과 공개'),article('p4','우주 보험 못 들던 기업 숨통 우주청 적극행정 결실'),...Array.from({length:12},(_,i)=>article(`stock${i}`,`3분기 반도체 GDP 성장 시장 분석 ${i}`))];
  store.addCandidates(date,prior);for(const item of prior)store.saveJudgment(date,{id:item.id,accepted:true,kind:'news',category:'stocks'},`local-model:${judgmentVersion}`);
  let context=[];
  await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:batch,health:[]}),judge:async(values,options)=>{context=options.context.map(x=>x.id);return values.map(x=>({id:x.id,accepted:true,kind:'news',category:'stocks'}));}});
  for(const id of ['p1','p2','p3','p4'])assert.ok(context.includes(id),`${id} missing from ${context}`);
 }finally{store.close();}
});
