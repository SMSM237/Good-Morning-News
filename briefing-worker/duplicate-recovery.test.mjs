import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from './store.mjs';
import {collectEdition} from './pipeline.mjs';
import {judgmentVersion} from './config.mjs';
const date='2026-10-27';
const item=id=>({id,title:`기사 ${id}`,sourceId:'test',publisher:'매체',sourceUrl:`https://example.com/${id}`,publishedAt:'2026-10-27T00:00:00Z'});
test('a duplicate candidate is reconsidered if the representative is no longer accepted',async()=>{
 const store=new Store(join(await mkdtemp(join(tmpdir(),'duplicate-recovery-')),'state.sqlite'));
 try{
  store.addCandidates(date,[item('a'),item('b')]);
  store.saveJudgment(date,{id:'a',accepted:true,kind:'news',category:'stocks'},`local-model:${judgmentVersion}`);
  store.saveJudgment(date,{id:'b',accepted:false,duplicateOf:'a',reason:'duplicate'},`local-model:${judgmentVersion}`);
  store.saveJudgment(date,{id:'a',accepted:false,reason:'no longer valid'},`local-model:${judgmentVersion}`);
  const seen=[];
  await collectEdition({date,store,deadline:Date.now()+3000,discover:async()=>({candidates:[],health:[]}),judge:async batch=>{seen.push(...batch.map(x=>x.id));return batch.map(x=>({id:x.id,accepted:true,kind:'news',category:'stocks'}));}});
  assert.deepEqual(seen,['b']);assert.equal(store.accepted(date)[0].id,'b');
 }finally{store.close();}
});
test('a duplicate remains rejected while its verified representative still exists',async()=>{
 const store=new Store(join(await mkdtemp(join(tmpdir(),'duplicate-recovery-')),'state.sqlite'));
 try{
  store.addCandidates(date,[item('a'),item('b')]);
  store.saveJudgment(date,{id:'a',accepted:true,kind:'news',category:'stocks'},`local-model:${judgmentVersion}`);
  store.saveJudgment(date,{id:'b',accepted:false,duplicateOf:'a',reason:'duplicate'},`local-model:${judgmentVersion}`);
  const seen=[];
  await collectEdition({date,store,deadline:Date.now()+3000,discover:async()=>({candidates:[],health:[]}),judge:async batch=>{seen.push(...batch.map(x=>x.id));return batch.map(x=>({id:x.id,accepted:true,kind:'news',category:'stocks'}));}});
  assert.equal(seen.length,0);assert.equal(store.pending(date).length,0);
 }finally{store.close();}
});
test('a duplicate is reconsidered if its representative is revised into a different story',async()=>{
 const store=new Store(join(await mkdtemp(join(tmpdir(),'duplicate-revised-target-')),'state.sqlite'));
 try{
  const a=item('a'),b=item('b');store.addCandidates(date,[a,b]);
  store.saveJudgment(date,{id:'a',accepted:true,kind:'news',category:'stocks'},`local-model:${judgmentVersion}`);
  store.saveJudgment(date,{id:'b',accepted:false,duplicateOf:'a',duplicateTargetHash:'previously-verified-target-hash'},`local-model:${judgmentVersion}`);
  store.addCandidates(date,[{...a,title:'완전히 다른 정정 기사'}]);
  store.saveJudgment(date,{id:'a',accepted:true,kind:'news',category:'stocks'},`local-model:${judgmentVersion}`);
  const seen=[];await collectEdition({date,store,deadline:Date.now()+3000,discover:async()=>({candidates:[],health:[]}),judge:async batch=>{seen.push(...batch.map(x=>x.id));return batch.map(x=>({id:x.id,accepted:true,kind:'news',category:'stocks'}));}});
  assert.ok(seen.includes('b'));
 }finally{store.close();}
});
test('legacy exact-title duplicates are reconsidered after the original title changes',async()=>{
 const store=new Store(join(await mkdtemp(join(tmpdir(),'legacy-duplicate-revised-')),'state.sqlite'));
 try{
  const a=item('a'),b={...item('b'),title:a.title};store.addCandidates(date,[a,b]);
  store.saveJudgment(date,{id:'a',accepted:true,kind:'news',category:'stocks'},`local-model:${judgmentVersion}`);
  store.saveJudgment(date,{id:'b',accepted:false,duplicateOf:'a',reason:'EXACT_TITLE_DUPLICATE'},'exact-dedup');
  store.addCandidates(date,[{...a,title:'정정된 다른 제목'}]);store.saveJudgment(date,{id:'a',accepted:true,kind:'news',category:'stocks'},`local-model:${judgmentVersion}`);
  const seen=[];await collectEdition({date,store,deadline:Date.now()+3000,discover:async()=>({candidates:[],health:[]}),judge:async batch=>{seen.push(...batch.map(x=>x.id));return batch.map(x=>({id:x.id,accepted:true,kind:'news',category:'stocks'}));}});
  assert.ok(seen.includes('b'));
 }finally{store.close();}
});
