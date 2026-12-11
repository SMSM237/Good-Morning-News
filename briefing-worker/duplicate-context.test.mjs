import test from 'node:test';
import assert from 'node:assert/strict';

import {selectDuplicateContext} from './duplicate-context.mjs';
const article=(id,title,extra={})=>({id,title,accepted:true,...extra});

test('matches four individual real-news themes without letting other candidates take their place',()=>{
 const batch=[
  article('a','한미약품, 체중관리 건기식 에피슬림 3종 출시'),
  article('b','반도체 수출 호조…3분기 GDP 1% 깜짝 성장'),
  article('c','보로노이, ESMO서 VRN11 1상 공개…뇌전이 환자 20명 중 4명 완전관해'),
  article('d','우주 사업자도 방산공제조합 이용, 우주청 적극행정 최우수 사례에'),
 ];
 const prior=[
  article('p1','비만 관리 진심…한미, 건기식 에피슬림 출시'),
  article('p2','3분기 한국경제 1% 깜짝 성장…연간 3% 달성 유력'),
  article('p3','보로노이 ESMO서 폐암 치료제 임상 결과공개'),
  article('p4','돈 없어 우주 보험 못 들던 기업 숨통 틔웠다…우주청 적극행정 결실'),
  ...Array.from({length:12},(_,i)=>article(`stock${i}`,`3분기 반도체 GDP 성장 시장 분석 ${i}`)),
 ];
 const chosen=selectDuplicateContext(batch,prior).map(x=>x.id);
 assert.ok(chosen.length<=6);for(const id of ['p1','p2','p3','p4'])assert.ok(chosen.includes(id),`${id} missing: ${chosen}`);
});

test('preserves split provisional decisions ahead of normal results and excludes current IDs',()=>{
 const input=[article('new','한미약품 에피슬림 출시')];
 const provisional=[article('left','한미 에피슬림 제품 출시')];
 const prior=[article('new','옛 제목'),article('left','기존 제목'),article('other','한미 에피슬림 체중관리 출시')];
 const chosen=selectDuplicateContext(input,prior,{provisional,limit:2});
 assert.deepEqual(chosen.map(x=>x.id),['left','other']);
 assert.equal(chosen[0].title,'한미 에피슬림 제품 출시');
});

test('a candidate with many similar records cannot crowd out another candidate',()=>{
 const input=[article('a','한미약품 에피슬림 건기식 출시'),article('b','우주쓰레기 청소선 포획 실험 발표')];
 const prior=[...Array.from({length:12},(_,i)=>article(`a${i}`,`한미약품 에피슬림 건기식 출시 ${i}`)),article('space','우주쓰레기 청소선 포획 기술 시험 공개')];
 const selected=selectDuplicateContext(input,prior).map(x=>x.id);
 assert.ok(selected.includes('space'));assert.ok(selected.some(x=>x.startsWith('a')));assert.ok(selected.length<=6);
});

test('later reports or changed numbers may be retrieved but are never removed by matching',()=>{
 const input=[article('a','삼성전자 3분기 영업이익 10조 발표')];
 const prior=[article('earlier','삼성전자 3분기 영업이익 11조 발표'),article('other','우주청 학교 우주항공 교육 추진')];
 const before=structuredClone(prior);const result=selectDuplicateContext(input,prior);
 assert.ok(result.some(x=>x.id==='earlier'));assert.deepEqual(prior,before);
 assert.equal(result.find(x=>x.id==='earlier').accepted,true);
});

test('rejects unrelated filler and never leaks the article being assessed into its own context',()=>{
 const input=[article('a','금리 동결과 원화 환율')];
 const prior=[article('a','금리 동결과 원화 환율'),article('b','프로야구 플레이오프 결승전 종료')];
 assert.deepEqual(selectDuplicateContext(input,prior),[]);
 assert.deepEqual(selectDuplicateContext(input,prior,{limit:0}),[]);
});

test('respects the maximum even when provisional results are duplicated or excessive',()=>{
 const input=[article('self','반도체 AI 칩 개발')];
 const provisional=[article('p','반도체 칩 시제품'),article('p','반도체 칩 신제품'),...Array.from({length:8},(_,i)=>article(`p${i}`,`반도체 칩 시제품 ${i}`))];
 const prior=[article('self','반도체 AI 칩 개발'),article('p','예전 제목'),article('no','관련없음',{accepted:false})];
 const selected=selectDuplicateContext(input,prior,{provisional,limit:100});
 assert.equal(selected.length,6);assert.equal(new Set(selected.map(x=>x.id)).size,6);
 assert.equal(selected[0].title,'반도체 칩 시제품');assert.ok(!selected.some(x=>x.id==='self'||x.id==='no'));
});
