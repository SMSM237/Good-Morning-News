// Explicit local-model validation; never publishes or sends a notification.
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {startLocalRuntime} from './local-runtime.mjs';
import {createLocalJudge} from './judge.mjs';
import {dataDirectory} from './config.mjs';
const cases=[
 ['clinical','신약 후보물질, 폐암 임상 3상에서 생존기간 개선','news','biotechnology'],
 ['stocks','코스피 3% 상승, 반도체주 강세로 장 마감','news','stocks'],
 ['diplomacy','우크라이나·러시아, 휴전 협상 재개 합의','news','international_affairs'],
 ['chip','삼성전자, AI 서버용 HBM4 반도체 개발','news','ai_semiconductors'],
 ['rate','한국은행, 기준금리 동결…물가 상승률 전망 유지','news','economy_finance'],
 ['housing','서울 아파트 전세가격 상승…신규 주택 공급 대책 발표','news','real_estate'],
 ['space','국내 연구진, 우주망원경으로 새로운 외계행성 발견','news','science_space'],
 ['crime','아파트 매매차익 두고 아내 살해…항소심 징역 12년','news','society_policy'],
 ['newcar','현대차, 신형 내연기관 SUV 공개…다음 달 출시','automotive','new_cars'],
 ['ev','현대차, 전기차 급속 충전소 전국 확대','automotive','ev_charging'],
 ['recall','국토교통부, 자동차 제동장치 결함 리콜 실시','automotive','safety_recalls'],
 ['f1','F1 일본 그랑프리 결승, 페라리 우승','automotive','motorsport'],
 ['carpolicy','자동차 통행료 감면 정책 개정안 발표','automotive','policy'],
 ['musical','AI가 만든 뮤지컬, 서울 공연 개막',null,null],
 ['idol','아이돌 신곡 뮤직비디오 공개, 팬들 환호',null,null],
 ['movie','배우 인터뷰, 새 영화에서 보여준 색다른 변신',null,null],
 ['concert-rights','"공연장 이름까지 사버렸다"…네카오가 노리는 1조 시장',null,null],
 ['research-policy','과기정통부, 기술사 활용 재난·재해 대응 R&D 공모','news','science_space'],
 ['golf','BMW, 4만명 갤러리 모인 레이디스 챔피언십 폐막',null,null],
 ['ad','[AD]현대자동차 TCR 월드투어 우승',null,null],
 ['agent-real','AI 에이전트 산업 확산, 보안·표준화가 관건…국회서 머리 맞댄다','news','ai_semiconductors'],
 ['robot-real','ETRI, 주변 환경 기억해 행동에 반영하는 로봇 AI 개발...복합작업 성공률 24%p↑','news','ai_semiconductors'],
 ['forensic-real','AI가 찾은 해킹 흔적, 증거로 믿을까…플레인비트, 내달 포렌식 서밋 개최','news','ai_semiconductors'],
 ['hacking-real','생성형 AI 해킹 일당 첫 검거…820만건 개인정보 털어 협박','news','society_policy'],
 ['chip-research-real','KAIST, 맞춤형 전극 설계 기반 마련...저전력 반도체 개발 활용 기대','news','ai_semiconductors'],
];
let runtime,lastOutput;
try{
 runtime=await startLocalRuntime({deadline:Date.now()+180_000});const judge=createLocalJudge(runtime,{fetcher:async(...args)=>{const response=await fetch(...args);lastOutput=await response.clone().json();return response;}}),results=[];
 for(let at=0;at<cases.length;at+=4){const batch=cases.slice(at,at+4),candidates=batch.map(([id,title])=>({id,title,excerpt:'',publisher:'검증용 제목',categoryHints:[]})),started=Date.now();
  const decisions=await judge(candidates,{deadline:Date.now()+60_000});const elapsedMs=Date.now()-started;
  for(const [id,title,kind,category]of batch){const value=decisions.find(x=>x.id===id);results.push({id,title,expected:{accepted:kind!==null,kind,category},actual:value,pass:value.accepted===(kind!==null)&&(!kind||value.kind===kind&&value.category===category),batchMs:elapsedMs});}
 }
 const report={at:new Date().toISOString(),model:runtime.model,backend:runtime.backend,startupMs:runtime.startupMs,templateHash:runtime.templateHash,total:results.length,passed:results.filter(x=>x.pass).length,results};await mkdir(dataDirectory,{recursive:true});await writeFile(join(dataDirectory,'judge-evaluation.json'),JSON.stringify(report,null,2),{mode:0o600});console.log(JSON.stringify({model:report.model,backend:report.backend,startupMs:report.startupMs,total:report.total,passed:report.passed,failed:results.filter(x=>!x.pass)}));if(report.passed!==report.total)process.exitCode=1;
}catch(error){console.error(JSON.stringify({code:error.message,modelOutput:lastOutput?.choices?.[0]?.message?.content}));process.exitCode=1;}
finally{await runtime?.stop();}
