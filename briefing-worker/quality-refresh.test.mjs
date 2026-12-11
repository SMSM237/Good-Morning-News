import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from './store.mjs';
import {collectEdition} from './pipeline.mjs';
test('a previously accepted rule-only article is re-evaluated by the local model',async()=>{
 const store=new Store(join(await mkdtemp(join(tmpdir(),'quality-refresh-')),'state.sqlite'));
 try{
  const date='2026-10-27',item={id:'a',title:'신약 임상 시험 결과 공개',sourceId:'feed',publisher:'매체',sourceUrl:'https://example.com/a',publishedAt:'2026-10-27T00:00:00Z',excerpt:''};
  store.addCandidates(date,[item]);store.saveJudgment(date,{id:'a',accepted:true,kind:'news',category:'biotechnology'},'degraded-explicit-rules');
  let calls=0;
  const result=await collectEdition({date,store,deadline:Date.now()+5000,discover:async()=>({candidates:[],health:[]}),judge:async values=>{calls++;return values.map(x=>({id:x.id,accepted:true,kind:'news',category:'biotechnology'}));}});
  assert.equal(calls,1);assert.match(store.accepted(date)[0].method,/^local-model:/);assert.equal(result.snapshot.news.articles.length,1);
 }finally{store.close();}
});
