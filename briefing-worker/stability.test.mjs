import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from './store.mjs';
import {collectEdition,buildSnapshot} from './pipeline.mjs';
import {judgmentVersion} from './config.mjs';

const now=Date.parse('2026-10-27T00:00:00Z');
const date='2026-10-27';
const article=(id,extra={})=>({id,title:`검증 기사 ${id}`,publisher:'테스트 매체',sourceId:'feed',sourceUrl:`https://example.com/${id}`,publishedAt:'2026-10-26T23:00:00Z',categoryHints:[],kindHint:null,...extra});
const decision=value=>({id:value.id,accepted:true,kind:'news',category:'economy_finance',reason:'test'});
async function temporaryStore(){return new Store(join(await mkdtemp(join(tmpdir(),'briefing-stability-')),'state.sqlite'));}

test('intermittent errors do not disable later batches and diagnostics never expose raw error text',async()=>{
 const store=await temporaryStore();let calls=0;
 try{
  const values=Array.from({length:16},(_,i)=>article(`a${i}`));
  const result=await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:values,health:[]}),judge:async batch=>{calls++;if(calls===1||calls===3)throw Error('MODEL_HTTP_503 private-key-should-not-appear');return batch.map(decision);}});
  assert.equal(calls,4);assert.equal(store.accepted(date).length,8);
  assert.ok(!JSON.stringify(result.errors).includes('private-key-should-not-appear'));
  assert.ok(result.errors.includes('MODEL_UNAVAILABLE'));
 }finally{store.close();}
});
test('a malformed response is isolated to one candidate instead of discarding a valid batch',async()=>{
 const store=await temporaryStore();
 try{
  const values=['a','bad','c','d'].map(id=>article(id));
  const result=await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:values,health:[]}),judge:async batch=>{if(batch.some(x=>x.id==='bad'))throw Error('MODEL_INVALID_DECISION');return batch.map(decision);}});
  assert.deepEqual(store.accepted(date).map(x=>x.id).sort(),['a','c','d']);
  assert.equal(result.degraded,1);assert.ok(result.errors.includes('MODEL_INVALID_DECISION'));
  assert.equal(store.pending(date).length,0);assert.equal(store.status(date).counts.find(x=>x.status==='deferred').count,1);
 }finally{store.close();}
});
test('successful split decisions remain available as duplicate context for later split decisions',async()=>{
 const store=await temporaryStore();
 try{
  const values=[article('a',{title:'금리 발표 첫 기사'}),article('b',{title:'기준금리 발표 뒤 보도'})];
  await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:values,health:[]}),judge:async (batch,{context})=>{
   if(batch.length>1)throw Error('MODEL_INVALID_ITEMS');
   if(batch[0].id==='b'&&context.some(x=>x.id==='a'))return [{id:'b',accepted:false,kind:null,category:null,duplicateOf:'a',reason:'same event'}];
   return batch.map(decision);
  }});
  assert.deepEqual(store.accepted(date).map(x=>x.id),['a']);
 }finally{store.close();}
});
test('split context uses only the newly judged version of a revised article',async()=>{
 const store=await temporaryStore();let seen=[];
 try{
  const old=article('a',{title:'증시 이전 소식'}),revised={...old,title:'전기차 신차 정정 소식'},other=article('b',{title:'금융 후속 소식'});
  store.addCandidates(date,[old]);store.saveJudgment(date,{id:'a',accepted:true,kind:'news',category:'stocks'},`local-model:${judgmentVersion}`);
  await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:[revised,other],health:[]}),judge:async(batch,{context})=>{
   if(batch.length>1)throw Error('MODEL_INVALID_ITEMS');
   if(batch[0].id==='b')seen=context.filter(x=>x.id==='a').map(x=>x.title);
   return batch.map(decision);
  }});
  assert.deepEqual(seen,['전기차 신차 정정 소식']);
 }finally{store.close();}
});
test('a persistently unreachable model opens the circuit instead of consuming the full budget on retries',async()=>{
 const store=await temporaryStore();let calls=0;
 try{
  const values=Array.from({length:24},(_,i)=>article(`a${i}`));
  const result=await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:values,health:[]}),judge:async()=>{calls++;throw Error('MODEL_HTTP_503');}});
  assert.equal(calls,3);assert.ok(result.errors.includes('MODEL_HTTP_503'));assert.equal(result.degraded,24);
 }finally{store.close();}
});
test('repeated malformed single-article responses open the circuit after bounded isolation',async()=>{
 const store=await temporaryStore();let calls=0;
 try{
  const values=Array.from({length:24},(_,i)=>article(`a${i}`));
  const result=await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:values,health:[]}),judge:async()=>{calls++;throw Error('MODEL_INVALID_JSON');}});
  assert.ok(calls<=7,`persistent malformed responses caused ${calls} requests`);
  assert.equal(result.degraded,24);assert.ok(result.errors.includes('MODEL_INVALID_JSON'));
 }finally{store.close();}
});
test('split retries count each model request once toward the daily processing budget',async()=>{
 const store=await temporaryStore();let calls=0;const started=Date.now();
 try{
  const values=['a','bad','c','d'].map(id=>article(id));
  const result=await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:values,health:[]}),judge:async batch=>{calls++;await new Promise(resolve=>setTimeout(resolve,30));if(batch.some(x=>x.id==='bad'))throw Error('MODEL_INVALID_DECISION');return batch.map(decision);}});
  assert.ok(calls>=5);assert.ok(result.aiMs <= Date.now()-started+20,`model time ${result.aiMs}ms exceeds elapsed wall time`);
 }finally{store.close();}
});
test('underfilled category hints are evaluated before already full categories',async()=>{
 const store=await temporaryStore();let first=[];
 try{
  const complete=['stocks','biotechnology','international_affairs','real_estate','society_policy'];
  const filled=complete.flatMap(category=>Array.from({length:10},(_,i)=>article(`${category}${i}`,{title:`${category} 기존 ${i}`,category})));
  store.addCandidates(date,filled);for(const item of filled)store.saveJudgment(date,{id:item.id,accepted:true,kind:'news',category:item.category},`local-model:${judgmentVersion}`);
  const values=[...complete.map((category,i)=>article(`full${i}`,{categoryHints:[category]})),article('economy',{categoryHints:['economy_finance']})];
  await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:values,health:[]}),judge:async batch=>{if(!first.length)first=batch.map(x=>x.id);return batch.map(decision);}});
  assert.ok(first.includes('economy'));
 }finally{store.close();}
});
test('automotive candidates retain opportunities while news categories are underfilled',async()=>{
 const store=await temporaryStore();let first=[];
 try{
  const values=[...Array.from({length:12},(_,i)=>article(`news${i}`,{categoryHints:['economy_finance']})),article('auto',{title:'현대차 신차 발표',kindHint:'automotive'})];
  await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:values,health:[]}),judge:async batch=>{if(!first.length)first=batch.map(x=>x.id);return batch.map(decision);}});
  assert.ok(first.includes('auto'));
 }finally{store.close();}
});
test('an old verified title awaiting revision cannot permanently reject another matching article',async()=>{
 const store=await temporaryStore();
 try{
  const old=article('a',{title:'금리 기존 발표'}),revised={...old,title:'금리 정정 발표'},other=article('b',{title:old.title});
  store.addCandidates(date,[old]);store.saveJudgment(date,{id:'a',accepted:true,kind:'news',category:'economy_finance'},`local-model:${judgmentVersion}`);
  await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:[revised,other],health:[]}),judge:async batch=>batch.map(decision)});
  assert.notEqual(store.status(date).counts.find(x=>x.status==='rejected')?.count,1);
  assert.equal(store.accepted(date).find(x=>x.id==='a')?.title,'금리 정정 발표');
  assert.ok(store.pending(date,Date.now()+16*60_000).some(x=>x.id==='b'));
 }finally{store.close();}
});
test('an explicit science ministry research call is not counted as an economics story',()=>{
 const value={...article('research',{title:'과기정통부, 기술사 활용 재난·재해 대응 R&D 공모'}),accepted:true,kind:'news',category:'economy_finance'};
 const snapshot=buildSnapshot(date,[value]);
 assert.equal(snapshot.counts.categoryCounts.science_space,1);
 assert.equal(snapshot.counts.categoryCounts.economy_finance,0);
});
