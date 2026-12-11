import test from 'node:test';
import assert from 'node:assert/strict';

import {parseDuplicateVerdicts as parse,createDuplicateVerifier as create,canCompareTitles as canCompare} from './duplicate-verifier.mjs';
const item=(id,title)=>({id,title,publisher:'매체',publishedAt:'2026-10-27T00:00:00Z'});
const pair=(a,b)=>({candidate:a,reference:b});
const pairs=[pair(item('a','한미약품, 체중관리 건기식 에피슬림 3종 출시'),item('p','비만 관리 진심…한미, 건기식 에피슬림 출시'))];
const answer=(candidateId,referenceId,sameEvent,confidence='high')=>({candidateId,referenceId,sameEvent,confidence});
test('only plausible matching titles enter the costly model comparison',()=>{
 assert.equal(canCompare(pairs[0].candidate.title,pairs[0].reference.title),true);
 assert.equal(canCompare('삼성전자 3분기 10조 실적','삼성전자 3분기 11조 실적'),false);
 assert.equal(canCompare('금리 동결과 환율','프로야구 경기 종료'),false);
});

test('a structured high-confidence same-event decision returns only the supplied real IDs',()=>{
 const out=parse(JSON.stringify({pairs:[answer('a','p',true)]}),pairs);
 assert.deepEqual(out.map(x=>[x.candidateId,x.referenceId,x.status]),[['a','p','duplicate']]);
});
test('different figures for the same metric prevent a positive duplicate decision',()=>{
 const input=[pair(item('a','삼성전자 3분기 영업이익 10조 발표'),item('p','삼성전자 3분기 영업이익 11조 발표'))];
 const out=parse(JSON.stringify({pairs:[answer('a','p',true)]}),input);
 assert.equal(out[0].status,'uncertain');assert.notEqual(out[0].status,'duplicate');
});
test('opposite movements for the same figure are not suppressed even if the model claims a duplicate',()=>{
 const input=[pair(item('a','삼성전자 주가 4% 상승 출발'),item('p','삼성전자 주가 4% 하락 출발'))];
 assert.equal(parse(JSON.stringify({pairs:[answer('a','p',true)]}),input)[0].status,'uncertain');
});
test('titles naming different event dates are retained even if the model claims a duplicate',()=>{
 const input=[pair(item('a','현대차 신차 공개 2026년 10월 27일 발표'),item('p','현대차 신차 공개 2026년 10월 28일 발표'))];
 assert.equal(parse(JSON.stringify({pairs:[answer('a','p',true)]}),input)[0].status,'uncertain');
});
test('different, uncertain and low-confidence answers never become duplicate decisions',()=>{
 for(const [same,confidence,expected] of [[false,'high','distinct'],[true,'low','uncertain'],[null,'low','uncertain']]){
  const out=parse(JSON.stringify({pairs:[answer('a','p',same,confidence)]}),pairs);
  assert.equal(out[0].status,expected);
 }
});
test('invented IDs, missing or duplicate records and contradictory fields are fail-closed',()=>{
 const malformed=[{pairs:[answer('a','invented',true)]},{pairs:[]},{pairs:[answer('a','p',true),answer('a','p',true)]},{pairs:[{...answer('a','p',true),uncertain:true}]},{pairs:[answer('a','p','yes')]}];
 for(const payload of malformed){const out=parse(JSON.stringify(payload),pairs);assert.equal(out.length,1);assert.equal(out[0].status,'uncertain');assert.equal(out[0].referenceId,'p');}
});
test('the verifier bounds a stalled network response by the provided deadline and preserves articles',async()=>{
 const evaluate=create({endpoint:'http://127.0.0.1:1234',apiKey:'test'},{fetcher:()=>new Promise(()=>{}),timeoutMs:1000});
 const now=Date.now();const out=await evaluate(pairs,{deadline:now+35});
 assert.ok(Date.now()-now<700);assert.equal(out[0].status,'uncertain');assert.equal(out[0].candidateId,'a');
});
test('two titles from the same company but different events must remain distinct when the model says so',()=>{
 const input=[pair(item('a','삼성전자 SK하이닉스 4% 상승 출발'),item('p','삼성전자 80조 SK하이닉스 40조 추가 환원 전망'))];
 assert.equal(parse(JSON.stringify({pairs:[answer('a','p',false)]}),input)[0].status,'distinct');
});
test('network errors and invalid JSON return uncertain, never a deletion',async()=>{
 const failing=create({endpoint:'http://127.0.0.1:1234',apiKey:'test'},{fetcher:async()=>{throw Error('private transport text');}});
 const broken=create({endpoint:'http://127.0.0.1:1234',apiKey:'test'},{fetcher:async()=>new Response('{bad',{status:200})});
 for(const fn of [failing,broken]){const out=await fn(pairs,{deadline:Date.now()+1000});assert.equal(out[0].status,'uncertain');assert.ok(!JSON.stringify(out).includes('private transport text'));}
});
test('a valid local-model response is parsed through the real endpoint contract',async()=>{
 const fn=create({endpoint:'http://127.0.0.1:1234',apiKey:'test'},{fetcher:async(url,init)=>{
  assert.equal(url,'http://127.0.0.1:1234/v1/chat/completions');assert.equal(init.method,'POST');
  const body=JSON.parse(init.body);assert.equal(body.response_format.type,'json_object');
  assert.match(body.messages[1].content,/에피슬림/);
  return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({pairs:[answer('a','p',true)]})}}]}),{status:200});
 }});
 const out=await fn(pairs,{deadline:Date.now()+1000});assert.equal(out[0].status,'duplicate');
});
test('more than four pairs or invalid/identical IDs are rejected before any model call',async()=>{
 let calls=0;const fn=create({endpoint:'http://127.0.0.1:1234',apiKey:'test'},{fetcher:async()=>{calls++;return new Response('{}');}});
 await assert.rejects(()=>fn(Array.from({length:5},()=>pairs[0])),/INVALID_DUPLICATE_INPUT/);
 await assert.rejects(()=>fn([pair(item('a','뉴스'),item('a','뉴스'))]),/INVALID_DUPLICATE_INPUT/);
 assert.equal(calls,0);
});
