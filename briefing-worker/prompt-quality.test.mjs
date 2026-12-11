import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalJudge,parseJudgments} from './judge.mjs';
test('judge receives publisher and publication dates to distinguish related but separate updates',async()=>{
 let prompt='';
 const runtime={endpoint:'http://127.0.0.1:9999',apiKey:'test-only'};
 const judge=createLocalJudge(runtime,{fetcher:async(_url,options)=>{
  prompt=JSON.parse(options.body).messages[1].content;
  return new Response(JSON.stringify({choices:[{message:{content:'{"items":[{"id":"new","accepted":true,"category":"stocks"}]}'}}]}));
 }});
 await judge([{id:'new',title:'기업 신규 분기 실적 발표',publisher:'매체 A',publishedAt:'2026-10-27T03:00:00Z',excerpt:''}],{context:[{id:'old',accepted:true,title:'기업 이전 분기 실적 발표',publisher:'매체 B',publishedAt:'2026-07-27T03:00:00Z'}],deadline:Date.now()+3000});
 assert.ok(prompt.includes('2026-10-27T03:00:00Z'));assert.ok(prompt.includes('2026-07-27T03:00:00Z'));
 assert.ok(prompt.includes('매체 A'));assert.ok(prompt.includes('매체 B'));assert.match(prompt,/different.*(?:numbers|dates|stage)/i);
 assert.match(prompt,/duplicate[^\n]*accepted=false/i);
});
test('a null optional kind does not discard a valid category, while a conflicting kind is rejected',()=>{
 const input=[{id:'a',title:'삼성전자 주가 상승',publisher:'매체',excerpt:''}];
 const value=JSON.stringify({items:[{id:'a',accepted:true,kind:null,category:'stocks'}]});
 assert.equal(parseJudgments(value,input)[0].category,'stocks');
 assert.throws(()=>parseJudgments(JSON.stringify({items:[{id:'a',accepted:true,kind:'automotive',category:'stocks'}]}),input),/MODEL_INVALID_CATEGORY/);
});
