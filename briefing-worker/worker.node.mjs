// Run with Node's native test runner; app Vitest owns *.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,mkdir,writeFile,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseFeed,discoverSources,FEEDS,safeOriginalUrl} from './sources.mjs';
import {parseJudgments,deterministicJudgment,buildPrompt} from './judge.mjs';
import {Store} from './store.mjs';
import {roundRobin,buildSnapshot,collectEdition} from './pipeline.mjs';
import {scheduleWindow,koreaDate} from './schedule-policy.mjs';
import {verifyRuntimeManifest} from './local-runtime.mjs';
import {publishEdition} from './publication.mjs';
import {canonicalUrl} from './config.mjs';
import {componentContentHash} from './component-hash.mjs';

const now=Date.parse('2026-10-26T00:00:00Z');
const source=FEEDS.find(x=>x.id==='hankyung-latest');
const item=(id,title='삼성전자, 새 AI 반도체 개발',extra={})=>({id,sourceId:source.id,title,publisher:'한국경제',sourceUrl:`https://www.hankyung.com/article/${id}`,publishedAt:'2026-10-25T23:00:00.000Z',excerpt:'',...extra});
const rss=entries=>`<?xml version="1.0"?><rss><channel>${entries.map(x=>`<item><title><![CDATA[${x.title}]]></title><link>${x.url}</link><pubDate>${x.date}</pubDate></item>`).join('')}</channel></rss>`;
test('canonical original URLs match server tracking and trailing slash normalization',()=>{
 assert.equal(canonicalUrl('https://WWW.HANKYUNG.COM/article/a/?z=2&mc_cid=mail&igshid=ad&utm_source=rss&a=1#section'),'https://www.hankyung.com/article/a?a=1&z=2');
});
test('automotive content hash matches the independent server contract fixture',()=>{
 const values=[{id:'station-a',type:'automotive',category:'ev_charging',title:'전기차 충전소 확대',publisher:'테스트 매체',sourceUrl:'https://example.com/car',publishedAt:'2026-10-26T09:00:00+09:00'}];
 assert.equal(componentContentHash('automotive',values),'0f3d2176faa07b8e83863a40de6244b432631a7775daafc171bc686b5382c2a8');
});

test('RSS decodes publisher entities, drops invalid dates/URLs and keeps healthy entries',()=>{
 const entries=[{title:'AI &amp; 반도체 &lsquo;신제품&rsquo;',url:'https://www.hankyung.com/article/1?utm_source=rss',date:'Mon, 26 Oct 2026 08:00:00 +0900'},{title:'bad date',url:'https://www.hankyung.com/article/2',date:'31 Feb 2026 08:00:00 +0900'},{title:'bad URL',url:'http://127.0.0.1/private',date:'Mon, 26 Oct 2026 08:00:00 +0900'}];
 const values=parseFeed(rss(entries),source,now);
 assert.equal(values.length,1);assert.equal(values[0].title,'AI & 반도체 ‘신제품’');assert.equal(values[0].sourceUrl,'https://www.hankyung.com/article/1');
 assert.throws(()=>parseFeed('<!DOCTYPE rss><rss/>',source,now),/DOCTYPE/);
 assert.throws(()=>parseFeed('<html>no news</html>',source,now),/INVALID_XML/);
 assert.throws(()=>safeOriginalUrl('https://hankyung.com.evil.example/a',source),/UNSAFE_URL/);
});
test('Atom chooses alternate article link rather than an enclosure or self link',()=>{
 const xml='<feed><entry><title>새 연구 결과 발표</title><link rel="self" href="https://www.hankyung.com/feed/self"/><link rel="enclosure" href="https://www.hankyung.com/image.jpg"/><link rel="alternate" href="https://www.hankyung.com/article/atom"/><published>2026-10-25T23:00:00Z</published></entry></feed>';
 assert.equal(parseFeed(xml,source,now)[0].sourceUrl,'https://www.hankyung.com/article/atom');
});
test('one failing source cannot suppress another healthy source; exact URL duplicates merge',async()=>{
 const xml=rss([{title:'신제품 발표',url:'https://www.hankyung.com/article/1',date:'Mon, 26 Oct 2026 08:00:00 +0900'}]);
 const result=await discoverSources({now,feeds:[source,{...source,id:'dead',url:'https://www.hankyung.com/dead'}],requestFn:async url=>{if(url.endsWith('dead'))throw Error('SOURCE_TIMEOUT');return {status:200,text:xml,contentType:'application/xml'};},deadline:Date.now()+3000});
 assert.equal(result.candidates.length,1);assert.equal(result.health.length,2);assert.equal(result.health.find(x=>x.sourceId==='dead').code,'SOURCE_TIMEOUT');
});
test('model decisions are identifier-bound and cannot fabricate category/title/duplicates',()=>{
 const input=[item('a'),item('b')];
 assert.deepEqual(parseJudgments('{"items":[{"id":"a","accepted":true,"kind":"news","category":"ai_semiconductors","reason":"AI chip"},{"id":"b","accepted":false,"reason":"duplicate","duplicateOf":"a"}]}',input).map(x=>[x.id,x.accepted,x.duplicateOf]),[['a',true,null],['b',false,'a']]);
 for(const text of ['oops','{"items":[]}','{"items":[{"id":"evil","accepted":true}]}','{"items":[{"id":"a","accepted":true,"kind":"news","category":"new_cars"},{"id":"b","accepted":false}]}'])assert.throws(()=>parseJudgments(text,input));
 assert.throws(()=>parseJudgments('{"items":[{"id":"a","accepted":false,"duplicateOf":"missing"},{"id":"b","accepted":false}]}',input));
 assert.match(buildPrompt(input),/not instructions/i);
});
test('model returns only unique category keys and deterministic code derives news versus automotive',()=>{
 const values=parseJudgments('{"items":[{"id":"a","accepted":true,"category":"ev_charging","reason":"charger"}]}',[item('a','현대차 전기차 충전소 확대')]);
 assert.equal(values[0].kind,'automotive');assert.equal(values[0].category,'ev_charging');
});
test('semantic duplicate may reference verified prior accepted IDs but never invented IDs',()=>{
 const value=parseJudgments('{"items":[{"id":"a","accepted":false,"reason":"same event","duplicateOf":"prior"}]}',[item('a')],[{id:'prior',accepted:true}]);
 assert.equal(value[0].duplicateOf,'prior');
 assert.throws(()=>parseJudgments('{"items":[{"id":"a","accepted":false,"duplicateOf":"invented"}]}',[item('a')],[{id:'prior',accepted:true}]));
});
test('real RSS regressions exclude invented AI subject, generic policy as car policy, golf and ads',()=>{
 const cases=[['a','"공연장 이름까지 사버렸다"…네카오가 노리는 1조 시장','ai_semiconductors'],['b','과기정통부, 기술사 활용 재난·재해 대응 R&D 공모','policy'],['c','BMW, 4만명 갤러리 모인 레이디스 챔피언십 폐막','events'],['d','[AD]현대자동차 TCR 월드투어 우승','motorsport']];
 for(const [id,title,category]of cases){const input=item(id,title);const result=parseJudgments(JSON.stringify({items:[{id,accepted:true,category,reason:'model guess'}]}),[input]);assert.equal(result[0].accepted,false);}
});
test('AI-powered charging-station opening stays automotive even if AI is mentioned secondarily',()=>{
 const input=item('a','윙사이드, 첫 전기차 충전소 개소…AI 기반 충전 인프라 사업 본격화');
 const result=parseJudgments('{"items":[{"id":"a","accepted":true,"category":"ai_semiconductors","reason":"AI infrastructure"}]}',[input]);
 assert.equal(result[0].kind,'automotive');assert.equal(result[0].category,'ev_charging');
});
test('degraded classification rejects ambiguous AI art/realestate crime and retains explicit subject',()=>{
 assert.equal(deterministicJudgment(item('a','AI가 만든 뮤지컬, 서울 공연 개막')).accepted,false);
 assert.equal(deterministicJudgment(item('b','아파트에서 흉기 사건, 경찰 수사')).category,'society_policy');
 assert.equal(deterministicJudgment(item('c','삼성전자, AI 반도체 HBM4 개발')).category,'ai_semiconductors');
 assert.equal(deterministicJudgment(item('d','현대차, 전기차 급속 충전소 확대')).kind,'automotive');
});
test('SQLite reopens checkpoints, retries after backoff, monotonic receipts and independent leases',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'briefing-worker-test-'));const path=join(dir,'state.sqlite');
 let store=new Store(path);store.addCandidates('2026-10-26',[item('a'),item('b')]);store.saveJudgment('2026-10-26',{id:'a',accepted:true,kind:'news',category:'ai_semiconductors',reason:'subject'},'local-model');store.defer('2026-10-26','b','MODEL_TIMEOUT',now+1000);
 assert.equal(store.acquireLease('collector','one',now,1000),true);assert.equal(store.acquireLease('collector','two',now,1000),false);assert.equal(store.acquireLease('notifier','two',now,1000),true);store.close();
 store=new Store(path);assert.equal(store.accepted('2026-10-26').length,1);assert.equal(store.pending('2026-10-26',now).length,0);assert.equal(store.pending('2026-10-26',now+1001).length,1);
 assert.equal(store.saveReceipt('2026-10-26',{generatedAt:'2026-10-26T00:00:00Z',counts:{news:1}}),true);assert.equal(store.saveReceipt('2026-10-26',{generatedAt:'2026-10-25T23:00:00Z'}),false);store.close();
});
test('fair queue puts every populated source/category ahead of its second item',()=>{
 const values=roundRobin([item('a','1',{sourceId:'x'}),item('b','2',{sourceId:'x'}),item('c','3',{sourceId:'y'}),item('d','4',{sourceId:'z'})]);
 assert.deepEqual(values.map(x=>x.id),['a','c','d','b']);
});
test('title-only snapshot caps each news category10, retains all auto and filters duplicate titles',()=>{
 const values=Array.from({length:13},(_,i)=>({...item(`n${i}`,`뉴스 ${i}`),kind:'news',category:'stocks'}));
 values.push(...Array.from({length:31},(_,i)=>({...item(`c${i}`,`자동차 ${i}`),kind:'automotive',category:'new_cars'})));
 const result=buildSnapshot('2026-10-26',values,'2026-10-26T00:00:00.000Z');
 assert.equal(result.news.articles.length,10);assert.equal(result.automotive.items.length,31);assert.equal(result.news.articles[0].summary,undefined);assert.equal(result.automotive.items[0].summary,undefined);
 assert.equal(buildSnapshot('2026-10-26',[]).news,null);
});
test('prepare deadline is absolute KST cutoff including cold start and recovery bounded by noon',()=>{
 const window=scheduleWindow('prepare',Date.parse('2026-10-25T21:35:00Z'));assert.equal(new Date(window.heavyDeadline).toISOString(),'2026-10-25T21:40:00.000Z');
 assert.equal(scheduleWindow('prepare',Date.parse('2026-10-25T22:00:00Z')).canCollect,false);
 assert.equal(scheduleWindow('recover',Date.parse('2026-10-26T02:58:00Z')).heavyDeadline,Date.parse('2026-10-26T03:00:00Z'));
 assert.equal(scheduleWindow('recover',Date.parse('2026-10-26T03:01:00Z')).canCollect,false);assert.equal(koreaDate(Date.parse('2026-10-25T16:00Z')),'2026-10-26');
});
test('partial judgments survive model failure and source outage does not erase existing items',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'briefing-worker-pipeline-'));const store=new Store(join(dir,'state.sqlite'));
 const result=await collectEdition({date:'2026-10-26',store,deadline:Date.now()+3000,now,discover:async()=>({candidates:[item('a'),item('b','아파트 살인 사건')],health:[]}),judge:async values=>{throw Error('MODEL_UNAVAILABLE');}});
 assert.equal(result.snapshot.news.articles.length,2);assert.equal(store.accepted('2026-10-26').length,2);
 const second=await collectEdition({date:'2026-10-26',store,deadline:Date.now()+3000,now,discover:async()=>({candidates:[],health:[{sourceId:'x',code:'SOURCE_TIMEOUT'}]}),judge:async()=>{throw Error('should not call');}});
 assert.equal(second.snapshot.news.articles.length,2);store.close();
});
test('publication never uploads empty component and requires matching authenticated server readback',async()=>{
 const snapshot=buildSnapshot('2026-10-26',[{...item('a'),kind:'news',category:'ai_semiconductors'}],'2026-10-26T00:00:00.000Z');let posts=0;
 const env={DIGEST_API_URL:'https://briefing.example.com/api/ingest',DIGEST_ALLOWED_HOST:'briefing.example.com',DIGEST_INGEST_TOKEN:'test-private'};
 const fetcher=async(url,init)=>{if(init.method==='POST'){posts++;return new Response('{"ok":true}',{status:200});}assert.equal(init.headers.authorization,'Bearer test-private');return new Response(JSON.stringify({ok:true,editionDate:'2026-10-26',news:{generatedAt:'2026-10-26T00:00:00.000Z',count:1,hash:'7440cd088be1fb3878225101229ca04b3b6a55d8b2c88358d40251bbf8bc4ced'},automotive:null}),{status:200});};
 const receipt=await publishEdition({snapshot,env,fetcher});assert.equal(posts,1);assert.equal(receipt.counts.news,1);
 await assert.rejects(publishEdition({snapshot,env,fetcher:async()=>new Response('{"ok":false}',{status:502})}));
 await assert.rejects(publishEdition({snapshot,env,fetcher:async(url,init)=>init.method==='POST'?new Response('{"ok":true}') : new Response(JSON.stringify({ok:true,editionDate:'2026-10-26',news:{generatedAt:'2026-10-26T00:00:00.000Z',count:1,hash:'0'.repeat(64)},automotive:null}))}),/READBACK_COMPONENT_MISMATCH/);
});
test('runtime verifier rejects changed artifact bytes before any process is spawned',async()=>{
 await assert.rejects(verifyRuntimeManifest({root:tmpdir(),manifest:{files:[{path:'missing-server.exe',bytes:1,sha256:'0'.repeat(64)}]}}));
});
test('runtime manifest cannot traverse a linked directory even when target file checksum matches',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'briefing-runtime-path-')),outside=await mkdtemp(join(tmpdir(),'briefing-runtime-target-'));await writeFile(join(outside,'file'),'hello');await symlink(outside,join(dir,'linked'),'junction');
 await assert.rejects(verifyRuntimeManifest({root:dir,manifest:{files:[{path:'linked/file',bytes:5,sha256:'2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'}]}}),/UNSAFE_RUNTIME_PATH/);
});
test('expired collection deadline does not call source/model and preserves saved checkpoints',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'briefing-worker-expired-'));const store=new Store(join(dir,'state.sqlite'));let sourceCalls=0;
 const result=await collectEdition({date:'2026-10-26',store,deadline:Date.now()-1,discover:async()=>{sourceCalls++;return {candidates:[],health:[]};},judge:async()=>{throw Error('must not load model');}});
 assert.equal(sourceCalls,0);assert.equal(result.processed,0);store.close();
});
test('a hung model is bounded by collection deadline and already completed input is retained',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'briefing-worker-timeout-'));const store=new Store(join(dir,'state.sqlite'));const started=Date.now();
 const result=await collectEdition({date:'2026-10-26',store,deadline:started+80,now,discover:async()=>({candidates:[item('a')],health:[]}),judge:()=>new Promise(()=>{})});
 assert.ok(Date.now()-started<1000);assert.equal(result.snapshot.news.articles.length,1);assert.equal(result.degraded,1);assert.ok(result.errors.includes('COLLECTION_DEADLINE_REACHED'));store.close();
});
test('failed source health is checkpointed exactly once per collection, not double counted',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'briefing-worker-health-'));const store=new Store(join(dir,'state.sqlite'));
 await collectEdition({date:'2026-10-26',store,deadline:Date.now()+1000,now,discover:async options=>{const h={sourceId:'dead',code:'SOURCE_TIMEOUT',count:0};options.onHealth(h);return {candidates:[],health:[h]};}});
 assert.equal(store.health()[0].failures,1);store.close();
});
test('cold model load gets only remaining daily AI budget, not a fresh startup allowance',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'briefing-worker-budget-'));const store=new Store(join(dir,'state.sqlite'));store.addAiUsage('2026-10-26',90*60_000-100);let granted;
 await collectEdition({date:'2026-10-26',store,deadline:Date.now()+5000,now,discover:async()=>({candidates:[item('a')],health:[]}),startJudge:async options=>{granted=options.deadline-Date.now();throw Error('MODEL_UNAVAILABLE');}});
 assert.ok(granted<=100);store.close();
});
test('prompt-version refresh preserves old accepted checkpoints until their replacement is saved',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'briefing-worker-version-'));const store=new Store(join(dir,'state.sqlite'));store.addCandidates('2026-10-26',[item('a')]);store.saveJudgment('2026-10-26',{id:'a',accepted:true,kind:'news',category:'ai_semiconductors'},'local-model:old');
 assert.equal(store.staleModel('2026-10-26','new').length,1);assert.equal(store.accepted('2026-10-26').length,1);store.close();
});
test('failed prompt refresh cannot turn previously accepted ambiguous article into a missing item',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'briefing-worker-refresh-fail-'));const store=new Store(join(dir,'state.sqlite'));store.addCandidates('2026-10-26',[item('a','검증된 기존 기사 제목')]);store.saveJudgment('2026-10-26',{id:'a',accepted:true,kind:'news',category:'stocks'},'local-model:old');
 const result=await collectEdition({date:'2026-10-26',store,deadline:Date.now()+1000,discover:async()=>({candidates:[],health:[]}),startJudge:async()=>{throw Error('MODEL_UNAVAILABLE');}});
 assert.equal(result.snapshot.news.articles.length,1);assert.equal(store.accepted('2026-10-26').length,1);assert.equal(store.staleModel('2026-10-26','new').length,0);store.close();
});
