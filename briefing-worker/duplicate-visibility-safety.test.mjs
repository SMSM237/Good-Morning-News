import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from './store.mjs';
import {collectEdition} from './pipeline.mjs';

const date='2026-10-27',now=Date.parse('2026-10-27T00:00:00Z');
const article=(id,title,ageMs)=>({id,title,sourceId:id,publisher:'테스트',sourceUrl:`https://example.com/${id}`,publishedAt:new Date(now-ageMs).toISOString(),excerpt:'',categoryHints:[],kindHint:null});
const accepted=id=>({id,accepted:true,kind:'news',category:'stocks',reason:'classified'});

test('a recent confirmed duplicate keeps an event visible when its verified representative was outside top ten',async()=>{
 const store=new Store(join(await mkdtemp(join(tmpdir(),'briefing-visible-representative-')),'state.sqlite'));
 try{
  const representative=article('a','삼성전자 3분기 이익 계획 발표',3*3600_000);
  const latest=article('b','삼성전자 3분기 이익 실적 발표',3600_000);
  const fillers=Array.from({length:10},(_,i)=>article(`f${i}`,`독립 주식 기사 ${i}`,2*3600_000+i*1000));
  store.addCandidates(date,[representative,...fillers]);
  for(const entry of [representative,...fillers])store.saveJudgment(date,accepted(entry.id),'local-model:title-judge-v4');
  const result=await collectEdition({date,store,now,deadline:Date.now()+5000,discover:async()=>({candidates:[latest],health:[]}),
   judge:async()=>[{id:'b',accepted:false,kind:null,category:null,duplicateOf:'a',reason:'same event'}],
   verifyDuplicates:async pairs=>pairs.map(pair=>({candidateId:pair.candidate.id,referenceId:pair.reference.id,status:'duplicate'})),
  });
  assert.equal(result.snapshot.counts.news,10);
  const urls=result.snapshot.news.articles.map(value=>value.sourceUrl);
  assert.ok(urls.includes(representative.sourceUrl)||urls.includes(latest.sourceUrl),'a confirmed recent event cannot disappear because its representative predates the other ten items');
 }finally{store.close();}
});
