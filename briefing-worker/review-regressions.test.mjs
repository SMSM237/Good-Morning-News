import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request as httpRequest} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdtemp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {requestSource,discoverSources} from './sources.mjs';
import * as sources from './sources.mjs';
import {Store} from './store.mjs';
import {verifyRuntimeManifest,fileHash} from './local-runtime.mjs';
import * as runtime from './local-runtime.mjs';
const source={id:'one',url:'https://one.example/rss',publisher:'출처',hosts:['one.example']};
test('an endless slow response is cancelled at the absolute deadline, not kept alive by chunks',async()=>{
 let closed=false;
 const server=createServer((_,res)=>{res.writeHead(200,{'content-type':'application/xml'});res.write('<rss>');const timer=setInterval(()=>res.write(' '),5);res.on('close',()=>{clearInterval(timer);closed=true;});});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const operation=requestSource(source.url,{timeoutMs:50,allowedHosts:source.hosts,resolveHost:async()=>[{address:'203.0.113.5',family:4}],requestFactory:(_,options,callback)=>httpRequest(`http://127.0.0.1:${server.address().port}`,{...options,lookup:undefined},callback)});
  await assert.rejects(Promise.race([operation,delay(250).then(()=>{throw Error('SOCKET_NOT_CANCELLED');})]),/SOURCE_TIMEOUT/);
  await delay(20);assert.equal(closed,true);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
test('changed publisher input is queued for a fresh judgment rather than inheriting an accepted label',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'briefing-revision-')),store=new Store(join(dir,'state.sqlite'));
 const before={id:'same-url',sourceId:'one',title:'반도체 신제품 공개',excerpt:'AI 칩',publisher:'매체',sourceUrl:'https://one.example/a',publishedAt:'2026-10-26T00:00:00Z'};
 try{store.addCandidates('2026-10-26',[before]);store.saveJudgment('2026-10-26',{id:before.id,accepted:true,kind:'news',category:'ai_semiconductors'},'local-model:current');
  store.addCandidates('2026-10-26',[{...before,title:'이 제목은 사건 기사로 변경',excerpt:'경찰 수사'}]);
  assert.equal(store.accepted('2026-10-26').length,1);assert.equal(store.accepted('2026-10-26')[0].title,before.title);assert.equal(store.pending('2026-10-26').length,1);
 }finally{store.close();}
});
test('the global candidate cap fairly retains all healthy source queues',async()=>{
 const feeds=['one','two','three'].map(id=>({...source,id,url:`https://${id}.example/rss`,hosts:[`${id}.example`]}));
 const result=await discoverSources({feeds,now:Date.parse('2026-10-26T09:00:00Z'),requestFn:async url=>{
  const host=new URL(url).hostname;return {status:200,contentType:'application/xml',text:`<rss><channel>${Array.from({length:1000},(_,i)=>`<item><title>기사 ${host} ${i}</title><link>https://${host}/${i}</link><pubDate>Mon, 26 Oct 2026 08:00:00 +0900</pubDate></item>`).join('')}</channel></rss>`};
 }});
 assert.equal(result.candidates.length,1200);
 assert.deepEqual(Object.fromEntries(feeds.map(f=>[f.id,result.candidates.filter(x=>x.sourceId===f.id).length])),{one:400,two:400,three:400});
});
test('runtime verification refuses an already expired deadline before reading the model',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'briefing-checksum-'));await writeFile(join(dir,'file'),'hello');
 await assert.rejects(verifyRuntimeManifest({root:dir,deadline:Date.now()-1,manifest:{files:[{path:'file',bytes:5,sha256:'2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'}]}}),/MODEL_DEADLINE/);
});
test('hash streaming checks a deadline during reads as well as before the stream',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'briefing-hash-deadline-'));const path=join(dir,'file');await writeFile(path,'hello');let ticks=0;
 await assert.rejects(fileHash(path,{deadline:2,clock:()=>ticks++}),/MODEL_DEADLINE/);
});
test('recovery retains a bounded edition queue and never evicts accepted articles',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'briefing-cap-')),store=new Store(join(dir,'state.sqlite'));
 try{
  for(let wave=0;wave<6;wave++)store.addCandidates('2026-10-27',Array.from({length:1200},(_,i)=>({id:`${wave}-${i}`,sourceId:`feed-${i%3}`,title:`기사 ${wave}-${i}`})));
  assert.equal(store.pending('2026-10-27').length,4800);
  store.saveJudgment('2026-10-27',{id:'0-0',accepted:true,kind:'news',category:'stocks'},'local-model:current');
  store.addCandidates('2026-10-27',[{id:'overflow',title:'새 기사'}]);
  assert.equal(store.accepted('2026-10-27')[0].id,'0-0');
  assert.equal(store.status('2026-10-27').counts.reduce((n,x)=>n+x.count,0),4800);
 }finally{store.close();}
});
test('unchanged judgments survive reopening while revised rejected inputs are requeued',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'briefing-reopen-')),path=join(dir,'state.sqlite');let store=new Store(path);
 const value={id:'one',title:'원래 기사'};
 try{store.addCandidates('2026-10-27',[value]);store.saveJudgment('2026-10-27',{id:'one',accepted:false},'local-model:current');
  store.addCandidates('2026-10-27',[value]);assert.equal(store.pending('2026-10-27').length,0);
  store.close();store=new Store(path);assert.equal(store.pending('2026-10-27').length,0);
  store.addCandidates('2026-10-27',[{...value,title:'정정된 기사'}]);store.close();store=new Store(path);
  assert.equal(store.pending('2026-10-27')[0].title,'정정된 기사');
 }finally{store.close();}
});
test('owner checks and health requests receive only the remaining startup time',()=>{
 const remainingTimeout=runtime.remainingTimeout??((_deadline,limit)=>limit);
 assert.equal(remainingTimeout(10050,10000,10000),50);
 assert.equal(remainingTimeout(30000,5000,10000),5000);
 assert.throws(()=>remainingTimeout(10000,5000,10000),/MODEL_DEADLINE/);
});
test('an empty IPv6 result cannot win over usable IPv4 addresses',async()=>{
 const select=sources.firstResolvedAddresses??(groups=>Promise.any(groups));
 assert.deepEqual(await select([Promise.resolve([]),delay(5).then(()=>[{address:'104.18.0.245',family:4}])]),[{address:'104.18.0.245',family:4}]);
});
