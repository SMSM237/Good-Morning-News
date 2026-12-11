import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Store} from './store.mjs';

const date='2026-10-27';
const old={id:'one',sourceId:'feed',title:'기존 주식 기사',sourceUrl:'https://example.com/a',publisher:'매체',publishedAt:'2026-10-27T00:00:00Z',excerpt:'기존 내용'};
const revised={...old,title:'정정된 경제 기사',excerpt:'새 내용'};
const judgment={id:'one',accepted:true,kind:'news',category:'stocks',reason:'기존 판정'};
async function fresh(){const dir=await mkdtemp(join(tmpdir(),'briefing-revision-safety-'));const path=join(dir,'state.sqlite');return {path,store:new Store(path)};}

test('changed input retains the matching last verified payload and decision during defer and reopen',async()=>{
 let {path,store}=await fresh();
 try{
  store.addCandidates(date,[old]);store.saveJudgment(date,judgment,'local-model:v1');store.addCandidates(date,[revised]);
  assert.equal(store.pending(date)[0].title,'정정된 경제 기사');
  assert.deepEqual(store.accepted(date).map(x=>[x.title,x.category,x.method]),[['기존 주식 기사','stocks','local-model:v1']]);
  store.defer(date,'one','MODEL_UNAVAILABLE',Date.now()+1000);store.close();store=new Store(path);
  assert.deepEqual(store.accepted(date).map(x=>[x.title,x.category]),[['기존 주식 기사','stocks']]);
  assert.equal(store.pending(date,Date.now()+2000)[0].title,'정정된 경제 기사');
  store.saveJudgment(date,{id:'one',accepted:true,kind:'news',category:'economy_finance'},'local-model:v2');
  assert.deepEqual(store.accepted(date).map(x=>[x.title,x.category,x.method]),[['정정된 경제 기사','economy_finance','local-model:v2']]);
  assert.equal(store.pending(date,Date.now()+2000).length,0);
 }finally{store.close();}
});

test('rejected revised article removes the previously verified result only after rejection',async()=>{
 const {store}=await fresh();
 try{store.addCandidates(date,[old]);store.saveJudgment(date,judgment,'local-model:v1');store.addCandidates(date,[revised]);
  assert.equal(store.accepted(date)[0].title,'기존 주식 기사');
  store.saveJudgment(date,{id:'one',accepted:false,kind:null,category:null,reason:'not relevant'},'local-model:v2');
  assert.equal(store.accepted(date).length,0);assert.equal(store.pending(date).length,0);
 }finally{store.close();}
});

test('unchanged article retains the verified result without unnecessary rejudgment',async()=>{
 let {path,store}=await fresh();
 try{store.addCandidates(date,[old]);store.saveJudgment(date,judgment,'local-model:v1');store.close();store=new Store(path);
  store.addCandidates(date,[{...old}]);assert.deepEqual(store.accepted(date).map(x=>[x.title,x.category]),[['기존 주식 기사','stocks']]);assert.equal(store.pending(date).length,0);
 }finally{store.close();}
});

test('existing database without revision columns migrates without losing verified articles',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'briefing-old-schema-')),path=join(dir,'state.sqlite');
 const db=new DatabaseSync(path);db.exec("CREATE TABLE candidates(edition TEXT NOT NULL,id TEXT NOT NULL,payload TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'queued',judgment TEXT,method TEXT,attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL DEFAULT 0,last_error TEXT,PRIMARY KEY(edition,id))");
 db.prepare('INSERT INTO candidates(edition,id,payload,status,judgment,method) VALUES(?,?,?,?,?,?)').run(date,'one',JSON.stringify(old),'accepted',JSON.stringify(judgment),'local-model:v1');db.close();
 let store=new Store(path);try{store.addCandidates(date,[revised]);store.close();store=new Store(path);
  assert.deepEqual(store.accepted(date).map(x=>[x.title,x.category]),[['기존 주식 기사','stocks']]);assert.equal(store.pending(date)[0].title,'정정된 경제 기사');
 }finally{store.close();}
});
