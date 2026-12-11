import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from './store.mjs';
import {collectEdition} from './pipeline.mjs';
import {parseJudgments} from './judge.mjs';

const date='2026-10-27';
const item=(id,title,hints=[],extra={})=>({id,title,sourceId:id,publisher:'매체',sourceUrl:`https://example.com/${id}`,publishedAt:'2026-10-27T00:00:00Z',categoryHints:hints,kindHint:null,excerpt:'',...extra});
async function fresh(){const dir=await mkdtemp(join(tmpdir(),'briefing-target-safety-'));return new Store(join(dir,'state.sqlite'));}

test('rejected duplicate retains its verified article when the representative is rejected before deadline',async()=>{
 const store=await fresh();
 try{
  const a=item('a','한국 증시 크게 상승',['stocks']),b=item('b','한국 증시 장초반 크게 상승',['stocks']);
  const fill=['biotechnology','science_space','real_estate'].map((hint,i)=>item(`f${i}`,`테스트 제목 ${i}`,[hint]));
  store.addCandidates(date,[a,b,...fill]);
  for(const x of [a,b])store.saveJudgment(date,{id:x.id,accepted:true,kind:'news',category:'stocks'},'local-model:old');
  const deadline=Date.now()+500;
  const result=await collectEdition({date,store,deadline,discover:async()=>({candidates:[],health:[]}),
   judge:async(batch,{context})=>{
    const items=batch.map(x=>x.id==='a'?{id:'a',accepted:false,duplicateOf:'b'}:x.id==='b'?{id:'b',accepted:false}:{id:x.id,accepted:true,category:'stocks'});
    return parseJudgments(JSON.stringify({items}),batch,context);
   },
   onProgress:()=>{if(!store.accepted(date).some(x=>x.id==='b'))while(Date.now()<deadline+1){};}
  });
  assert.ok(result.snapshot.news?.articles.some(x=>x.sourceUrl===a.sourceUrl),'last verified A must remain visible when its duplicate target disappears');
 }finally{store.close();}
});

test('previous duplicate is reconsidered when its accepted target is excluded by the current subject guard',async()=>{
 const store=await fresh();
 try{
  const a=item('a','현대차 부스 전기차 박람회',[],{excerpt:'전기차 전시'});
  const b=item('b','와인엑스포 관람에 지역 관광까지…대전 기차여행',[],{excerpt:'기차 차량으로 이동'});
  store.addCandidates(date,[a,b]);
  store.saveJudgment(date,{id:'b',accepted:true,kind:'automotive',category:'events'},'local-model:title-judge-v3');
  store.saveJudgment(date,{id:'a',accepted:false,kind:null,category:null,duplicateOf:'b'},'local-model:title-judge-v3');
  const result=await collectEdition({date,store,deadline:Date.now()+3000,discover:async()=>({candidates:[],health:[]}),
   judge:async(batch,{context})=>parseJudgments(JSON.stringify({items:batch.map(x=>({id:x.id,accepted:true,category:'events'}))}),batch,context)
  });
  assert.ok(result.snapshot.automotive?.items.some(x=>x.id==='a'),'A must return to the queue when its target cannot appear');
 }finally{store.close();}
});
