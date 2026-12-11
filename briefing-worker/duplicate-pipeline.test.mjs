import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from './store.mjs';
import {collectEdition} from './pipeline.mjs';
import {judgmentVersion} from './config.mjs';
const date='2026-10-27',now=Date.parse('2026-10-27T00:00:00Z');
const item=(id,title)=>({id,title,sourceId:'feed',publisher:'매체',sourceUrl:`https://example.com/${id}`,publishedAt:'2026-10-26T23:00:00Z',excerpt:'',categoryHints:[]});
async function fixture(){const store=new Store(join(await mkdtemp(join(tmpdir(),'duplicate-pipeline-')),'state.sqlite'));const a=item('a','한미 건기식 에피슬림 출시');store.addCandidates(date,[a]);store.saveJudgment(date,{id:'a',accepted:true,kind:'news',category:'biotechnology'},`local-model:${judgmentVersion}`);return store;}
const b=item('b','한미약품 건기식 에피슬림 출시 3종');
test('the real collector excludes a candidate only after a matching second-stage confirmation',async()=>{
 const store=await fixture();try{
  let calls=0;
  const result=await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:[b],health:[]}),judge:async items=>items.map(x=>({id:x.id,accepted:true,kind:'news',category:'biotechnology'})),verifyDuplicates:async pairs=>{calls++;return pairs.map(x=>({candidateId:x.candidate.id,referenceId:x.reference.id,status:'duplicate',code:'MODEL_CONFIRMED'}));}});
  assert.equal(calls,1);assert.deepEqual(store.accepted(date).map(x=>x.id),['a']);
  assert.equal(result.duplicateChecks,1);assert.equal(result.duplicateConfirmed,1);assert.equal(result.deduplicated,1);
 }finally{store.close();}
});
test('uncertain verification preserves a candidate even when the classifier claims a duplicate',async()=>{
 const store=await fixture();try{
  await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:[b],health:[]}),judge:async()=>[{id:'b',accepted:false,duplicateOf:'a',reason:'duplicate'}],verifyDuplicates:async pairs=>pairs.map(x=>({candidateId:x.candidate.id,referenceId:x.reference.id,status:'uncertain',code:'MODEL_UNCERTAIN'}))});
  assert.deepEqual(store.accepted(date).map(x=>x.id),['a']);assert.equal(store.pending(date,Date.now()+16*60_000)[0].id,'b');
 }finally{store.close();}
});
test('failed verifier never removes an otherwise accepted article',async()=>{
 const store=await fixture();try{
  await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:[b],health:[]}),judge:async items=>items.map(x=>({id:x.id,accepted:true,kind:'news',category:'biotechnology'})),verifyDuplicates:async()=>{throw Error('offline');}});
  assert.deepEqual(store.accepted(date).map(x=>x.id).sort(),['a','b']);
 }finally{store.close();}
});
test('a model claim of duplication without a valid reference is deferred rather than discarded',async()=>{
 const store=await fixture();try{
  await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:[b],health:[]}),judge:async()=>[{id:'b',accepted:false,duplicateOf:null,reason:'same event duplicate'}],verifyDuplicates:async()=>[]});
  assert.deepEqual(store.accepted(date).map(x=>x.id),['a']);assert.ok(store.pending(date,Date.now()+16*60_000).some(x=>x.id==='b'));
 }finally{store.close();}
});
