import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from './store.mjs';
import {collectEdition} from './pipeline.mjs';

const now=Date.parse('2026-10-27T00:00:00Z'),date='2026-10-27';
const item=(id,title)=>({id,title,sourceId:id,publisher:'테스트 매체',sourceUrl:`https://example.com/${id}`,publishedAt:'2026-10-26T23:00:00.000Z',excerpt:'',categoryHints:[],kindHint:null});
const accepted=id=>({id,accepted:true,kind:'news',category:'stocks',reason:'test'});
const run=(store,candidates,judge,verifyDuplicates)=>collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates,health:[]}),judge,verifyDuplicates});
async function tempStore(){return new Store(join(await mkdtemp(join(tmpdir(),'briefing-duplicate-boundary-')),'state.sqlite'));}

test('two revised representatives cannot suppress each other while one remains pending',async()=>{
 const store=await tempStore();
 try{
  const a=item('a','삼성전자 3분기 영업이익 실적 전망'),b=item('b','삼성전자 3분기 영업이익 실적 발표');
  store.addCandidates(date,[a,b]);for(const entry of [a,b])store.saveJudgment(date,accepted(entry.id),'local-model:title-judge-v4');
  const revised=[{...a,title:a.title+' 정정'},{...b,title:b.title+' 정정'}];
  const out=await run(store,revised,async batch=>batch.map(x=>accepted(x.id)),async pairs=>pairs.map(p=>({candidateId:p.candidate.id,referenceId:p.reference.id,status:'duplicate'})));
  assert.deepEqual(store.accepted(date).map(x=>x.id).sort(),['a','b']);
  assert.equal(out.snapshot.counts.news,2);
 }finally{store.close();}
});

test('a candidate judged distinct on verification is reclassified without the disproved representative',async()=>{
 const store=await tempStore();let calls=0;
 try{
  const a=item('a','삼성전자 3분기 이익 계획 발표'),b=item('b','삼성전자 3분기 이익 실적 발표');
  store.addCandidates(date,[a]);store.saveJudgment(date,accepted('a'),'local-model:title-judge-v4');
  await run(store,[b],async (batch,{context})=>{
   calls++;if(calls===1)return [{id:'b',accepted:false,kind:null,category:null,duplicateOf:'a',reason:'duplicate'}];
   assert.equal(context.some(x=>x.id==='a'),false);return batch.map(x=>accepted(x.id));
  },async pairs=>pairs.map(p=>({candidateId:p.candidate.id,referenceId:p.reference.id,status:'distinct'})));
  assert.equal(calls,2);assert.deepEqual(store.accepted(date).map(x=>x.id).sort(),['a','b']);
 }finally{store.close();}
});

test('if reclassification after a distinct verdict fails the earlier verified candidate is kept',async()=>{
 const store=await tempStore();let calls=0;
 try{
  const a=item('a','삼성전자 3분기 이익 계획 발표'),oldB=item('b','삼성전자 3분기 이익 수정전'),newB={...oldB,title:'삼성전자 3분기 이익 실적 발표'};
  store.addCandidates(date,[a,oldB]);for(const entry of [a,oldB])store.saveJudgment(date,accepted(entry.id),'local-model:title-judge-v4');
  await run(store,[newB],async ()=>{calls++;if(calls===1)return [{id:'b',accepted:false,kind:null,category:null,duplicateOf:'a',reason:'duplicate'}];throw Error('MODEL_HTTP_503');},async pairs=>pairs.map(p=>({candidateId:p.candidate.id,referenceId:p.reference.id,status:'distinct'})));
  assert.equal(calls,2);assert.deepEqual(store.accepted(date).map(x=>[x.id,x.title]).sort(),[['a',a.title],['b',oldB.title]]);
  assert.equal(store.status(date).counts.find(x=>x.status==='deferred')?.count,1);
 }finally{store.close();}
});
