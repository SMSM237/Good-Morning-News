import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {publishEdition} from './publication.mjs';
import {componentContentHash} from './component-hash.mjs';
import {notifyEdition} from './notify.mjs';
const generatedAt='2026-10-26T00:00:00.000Z';
const article={category:'stocks',rank:1,title:'기업 실적 발표',publisher:'매체',sourceUrl:'https://example.org/one',publishedAt:generatedAt};
const auto={id:'a1',type:'automotive',category:'new_cars',title:'제조사 신차 공개',publisher:'매체',sourceUrl:'https://example.org/car',publishedAt:generatedAt};
const snapshot={editionDate:'2026-10-26',generatedAt,news:{digestDate:'2026-10-26',generatedAt,articles:[article]},automotive:{kind:'automotive',generatedAt,status:'partial',items:[auto]}};
const env={DIGEST_API_URL:'https://briefing.example.com',DIGEST_ALLOWED_HOST:'briefing.example.com',INGEST_TOKEN:'fixture-legacy-secret'};
test('publisher preserves the existing INGEST_TOKEN configuration rather than requiring a renamed secret',async()=>{
 const one={...snapshot,automotive:null};
 const result=await publishEdition({snapshot:one,env,fetcher:async(_,init)=>{
   assert.equal(init.headers.authorization,'Bearer fixture-legacy-secret');
   return Response.json(init.method==='POST'?{ok:true}:{ok:true,editionDate:one.editionDate,news:{generatedAt,count:1,hash:componentContentHash('news',[article])}});
 }});assert.equal(result.counts.news,1);
});
test('notifier preserves the same existing INGEST_TOKEN configuration',async()=>{
 const dataDirectory=await mkdtemp(join(tmpdir(),'briefing-integration-'));
 const result=await notifyEdition({date:'2026-10-26',now:new Date('2026-10-26T07:00:00+09:00'),env,dataDirectory,fetcher:async(_,init)=>{
  assert.equal(init.headers.authorization,'Bearer fixture-legacy-secret');
  return Response.json({ok:true,code:'PUSH_SERVICE_ACCEPTED',accepted:1,attempted:1});
 }});assert.equal(result.ok,true);
});
test('a news transport failure does not prevent independent automotive publication and verification',async()=>{
 let autoPosted=false;
 const result=await publishEdition({snapshot,env:{...env,DIGEST_INGEST_TOKEN:env.INGEST_TOKEN},fetcher:async(url,init)=>{
  if(init.method==='POST'&&new URL(url).pathname==='/api/ingest')throw Error('fixture network outage');
  if(init.method==='POST'){autoPosted=true;return Response.json({ok:true});}
  return Response.json({ok:true,editionDate:snapshot.editionDate,news:null,automotive:{generatedAt,count:1,hash:componentContentHash('automotive',[auto])}});
 }});assert.equal(autoPosted,true);assert.equal(result.counts.automotive,1);assert.equal(result.partial,true);
});
