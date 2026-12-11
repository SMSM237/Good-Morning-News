import {randomUUID} from 'node:crypto';
import {config,categories,autoCategories,titleKey,hash,judgmentVersion,duplicateTargetFingerprint} from './config.mjs';
import {discoverSources} from './sources.mjs';
import {deterministicJudgment,subjectAllowed,routeExplicitCharging} from './judge.mjs';
import {selectDuplicateContext} from './duplicate-context.mjs';
import {canCompareTitles} from './duplicate-verifier.mjs';
export function roundRobin(values){const groups=new Map();for(const value of values){const key=(value.categoryHints?.[0]??value.kindHint??value.sourceId);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(value);}const result=[];while([...groups.values()].some(x=>x.length))for(const group of groups.values())if(group.length)result.push(group.shift());return result;}
function prioritizeDeficits(values,counts){
 const groups=[[],[],[]];
 for(const value of roundRobin(values)){
  const hints=(value.categoryHints??[]).filter(x=>categories.includes(x));
  const inferred=deterministicJudgment(value);
  if(inferred.accepted&&inferred.kind==='news'&&!hints.includes(inferred.category))hints.push(inferred.category);
  const rank=hints.some(x=>(counts[x]??0)<config.newsPerCategory)?0:hints.length?2:1;
  groups[rank].push(value);
 }
 const ordered=[];for(let i=0;i<Math.max(groups[0].length,groups[1].length);i++){if(groups[0][i])ordered.push(groups[0][i]);if(groups[1][i])ordered.push(groups[1][i]);}return [...ordered,...groups[2]];
}
function modelErrorCode(error){
 const message=typeof error?.message==='string'?error.message:'';
 if(/^MODEL_(?:INVALID_JSON|INVALID_ITEMS|INVALID_DECISION|INVALID_CATEGORY|INVALID_DUPLICATE|DEADLINE|HTTP_\d{3})$/.test(message))return message;
 if(error?.name==='TimeoutError'||error?.name==='AbortError')return 'MODEL_TIMEOUT';
 return 'MODEL_UNAVAILABLE';
}
export function buildSnapshot(date,accepted,generatedAt=new Date().toISOString()){
 const seenUrls=new Set(),seenTitles=new Set(),news=[],auto=[],counts=Object.fromEntries(categories.map(x=>[x,0]));
 for(const value of accepted.map(routeExplicitCharging).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt))){
  if(seenUrls.has(value.sourceUrl)||seenTitles.has(titleKey(value.title))||!subjectAllowed(value))continue;
  const fields={title:value.title,publisher:value.publisher,sourceUrl:value.sourceUrl,publishedAt:value.publishedAt};
  if(value.kind==='news'&&categories.includes(value.category)&&counts[value.category]<config.newsPerCategory){counts[value.category]++;news.push({...fields,category:value.category,rank:counts[value.category]});}
  else if(value.kind==='automotive'&&autoCategories.includes(value.category))auto.push({...fields,id:value.id,type:'automotive',category:value.category});else continue;
  seenUrls.add(value.sourceUrl);seenTitles.add(titleKey(value.title));
 }
 return {editionDate:date,generatedAt,news:news.length?{digestDate:date,generatedAt,sourceRunner:config.sourceRunner,categoryKeys:[...categories],articles:news}:null,automotive:auto.length?{kind:'automotive',generatedAt,status:autoCategories.every(key=>auto.filter(x=>x.category===key).length>=3)?'ready':'partial',items:auto}:null,counts:{news:news.length,automotive:auto.length,categoryCounts:counts},provenanceHash:hash(accepted.map(x=>({id:x.id,category:x.category,method:x.method,inputHash:hash({title:x.title,excerpt:x.excerpt,publisher:x.publisher,publishedAt:x.publishedAt,sourceUrl:x.sourceUrl,categoryHints:x.categoryHints,kindHint:x.kindHint})})).sort((a,b)=>a.id.localeCompare(b.id)))};
}
function visibleInSnapshot(date,accepted,value){
 const snapshot=buildSnapshot(date,accepted);
 return [...(snapshot.news?.articles??[]),...(snapshot.automotive?.items??[])].some(item=>item.sourceUrl===value.sourceUrl);
}
export async function collectEdition({date,store,deadline,now=Date.now(),discover=discoverSources,judge,verifyDuplicates,startJudge,onProgress=()=>{}}){
 const owner=randomUUID();if(!store.acquireLease('collector',owner,Date.now(),Math.max(1000,deadline-Date.now()+120_000)))throw Error('COLLECTOR_BUSY');
 let runtime,degraded=0,processed=0,consecutiveFailures=0,duplicateChecks=0,duplicateConfirmed=0,duplicateUncertain=0,deduplicated=0;const errors=[];
 try{
  const recorded=new Set();
  const result=Date.now()<deadline?await discover({now,deadline:Math.min(deadline,Date.now()+25_000),shouldTry:id=>store.shouldTrySource(id),onHealth:value=>{store.sourceHealth(value);recorded.add(value.sourceId);}}):{candidates:[],health:[]};
  // A 24-hour rolling issue includes yesterday's late news without relabelling publication dates.
  const candidates=result.candidates.filter(value=>Date.parse(value.publishedAt)>=now-24*3600_000&&Date.parse(value.publishedAt)<=now);const queued=store.addCandidates(date,candidates);if(queued?.deferred)errors.push('EDITION_QUEUE_LIMIT');
  for(const value of result.health??[])if(!recorded.has(value.sourceId))store.sourceHealth(value);
  const validRepresentatives=new Map(store.accepted(date).map(routeExplicitCharging).filter(x=>subjectAllowed(x)).map(x=>[x.id,{hash:duplicateTargetFingerprint(x),titleKey:titleKey(x.title)}]));
  store.revisitOrphanedDuplicates(date,validRepresentatives);
  const pending=prioritizeDeficits([...store.staleModel(date,judgmentVersion),...store.pending(date)],buildSnapshot(date,store.accepted(date)).counts.categoryCounts);
  if(pending.length&&Date.now()<deadline&&store.aiUsed(date)<config.dailyAiMs&&!judge&&startJudge){const before=Date.now();try{runtime=await startJudge({deadline:Math.min(deadline,before+config.dailyAiMs-store.aiUsed(date))});judge=runtime.judge;verifyDuplicates=runtime.verifyDuplicates;}catch(error){errors.push('MODEL_START_UNAVAILABLE');}finally{store.addAiUsage(date,Date.now()-before);}}
  const titleSeen=new Map(store.accepted(date).map(value=>[titleKey(value.title),value.id]));
  const revisingIds=new Set(pending.map(value=>value.id));
  async function evaluate(inputs,provisional=[],excludedIds=new Set()){
   if(!inputs.length)return [];
   if(judge&&consecutiveFailures<3&&Date.now()<deadline&&store.aiUsed(date)<config.dailyAiMs){
    const started=Date.now(),requestDeadline=Math.min(deadline,started+Math.min(config.modelRequestMs,config.dailyAiMs-store.aiUsed(date)));let timer,split=false;
    try{
     const eligible=x=>!excludedIds.has(x.id)&&subjectAllowed(x)&&!inputs.some(input=>input.id===x.id);
     const context=selectDuplicateContext(inputs,store.accepted(date).filter(eligible),{provisional:provisional.filter(eligible)});
     const decisions=await Promise.race([judge(inputs,{deadline:requestDeadline,context}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('MODEL_DEADLINE')),Math.max(1,requestDeadline-Date.now()));})]);
     for(const decision of decisions){const item=inputs.find(x=>x.id===decision.id);if(item&&decision.accepted)provisional.push({...item,...decision});}
     consecutiveFailures=0;return decisions.map(decision=>({decision,method:`local-model:${judgmentVersion}`}));
    }catch(error){
     const code=modelErrorCode(error);errors.push(Date.now()>=deadline?'COLLECTION_DEADLINE_REACHED':code);
     if(!code.startsWith('MODEL_INVALID_')||inputs.length===1)consecutiveFailures++;
     else if(inputs.length>1&&Date.now()<deadline)split=true;
    }finally{clearTimeout(timer);store.addAiUsage(date,Date.now()-started);}
    if(split){const middle=Math.floor(inputs.length/2);return [...await evaluate(inputs.slice(0,middle),provisional,excludedIds),...await evaluate(inputs.slice(middle),provisional,excludedIds)];}
   }
   degraded+=inputs.length;return inputs.map(value=>({decision:deterministicJudgment(value),method:'degraded-explicit-rules'}));
  }
  for(let at=0;at<pending.length&&Date.now()<deadline;at+=config.batchSize){
   const batch=pending.slice(at,at+config.batchSize),inputs=[];
   for(const candidate of batch){const duplicate=titleSeen.get(titleKey(candidate.title));if(duplicate&&duplicate!==candidate.id){if(revisingIds.has(duplicate)){store.defer(date,candidate.id,'DUPLICATE_REVISION_PENDING',Date.now()+15*60_000);}else {const accepted=store.accepted(date),target=accepted.find(x=>x.id===duplicate);if(target&&!visibleInSnapshot(date,accepted,target)&&Date.parse(candidate.publishedAt)>Date.parse(target.publishedAt)){store.saveJudgment(date,{id:candidate.id,accepted:true,kind:target.kind,category:target.category,reason:'EXACT_DUPLICATE_NEWER_REPRESENTATIVE',duplicateOf:null},`local-model:${judgmentVersion}`);titleSeen.set(titleKey(candidate.title),candidate.id);}else store.saveJudgment(date,{id:candidate.id,accepted:false,kind:null,category:null,reason:'EXACT_TITLE_DUPLICATE',duplicateOf:duplicate},'exact-dedup');revisingIds.delete(candidate.id);}}else inputs.push(candidate);}
   if(!inputs.length)continue;const decisions=await evaluate(inputs);
   const confirmed=new Map(),distinct=new Map(),prior=store.accepted(date).map(routeExplicitCharging).filter(x=>subjectAllowed(x)),priorById=new Map(prior.map(x=>[x.id,x]));
   const inputById=new Map(inputs.map(x=>[x.id,x]));
   const pairs=[];
   for(const {decision,method} of decisions){
    if(method==='degraded-explicit-rules')continue;
    const candidate=inputById.get(decision.id);if(!candidate)continue;
    const reference=decision.duplicateOf?(priorById.get(decision.duplicateOf)??inputById.get(decision.duplicateOf)):decision.accepted?selectDuplicateContext([candidate],prior).find(value=>canCompareTitles(candidate.title,value.title)):null;
    if(reference&&canCompareTitles(candidate.title,reference.title))pairs.push({candidate,reference});
   }
   if(pairs.length&&verifyDuplicates&&Date.now()<deadline&&store.aiUsed(date)<config.dailyAiMs){
    const started=Date.now(),requestDeadline=Math.min(deadline,started+Math.min(30_000,config.dailyAiMs-store.aiUsed(date)));let timer;
    duplicateChecks+=pairs.length;
    try{
     const results=await Promise.race([verifyDuplicates(pairs,{deadline:requestDeadline}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('MODEL_DEADLINE')),Math.max(1,requestDeadline-Date.now()));})]);
     if(Array.isArray(results)){for(const result of results){if(!pairs.some(pair=>pair.candidate.id===result?.candidateId&&pair.reference.id===result?.referenceId))continue;if(result.status==='duplicate'){confirmed.set(result.candidateId,result.referenceId);duplicateConfirmed++;}else if(result.status==='distinct')distinct.set(result.candidateId,result.referenceId);else if(result.status==='uncertain')duplicateUncertain++;}}
     else{duplicateUncertain+=pairs.length;errors.push('DUPLICATE_VERIFICATION_UNAVAILABLE');}
    }catch{duplicateUncertain+=pairs.length;errors.push('DUPLICATE_VERIFICATION_UNAVAILABLE');}finally{clearTimeout(timer);store.addAiUsage(date,Date.now()-started);}
   }
   for(const entry of decisions){let {decision,method}=entry;const candidate=inputs.find(value=>value.id===decision.id);if(!candidate)continue;
    if(!decision.accepted&&decision.duplicateOf&&distinct.get(candidate.id)===decision.duplicateOf){const retried=await evaluate([candidate],[],new Set([decision.duplicateOf]));const replacement=retried.find(x=>x.decision.id===candidate.id);if(!replacement?.decision.accepted||replacement.decision.duplicateOf){store.defer(date,candidate.id,'DISTINCT_RECLASSIFICATION_PENDING',Date.now()+15*60_000);continue;}({decision,method}=replacement);}
    if(method==='degraded-explicit-rules'&&!decision.accepted){store.defer(date,decision.id,'AMBIGUOUS_WITHOUT_MODEL',Date.now()+15*60_000);continue;}
    if(!decision.accepted&&!decision.duplicateOf&&/duplicate|중복|같은\s*(?:기사|사건)/i.test(String(decision.reason??''))){store.defer(date,decision.id,'DUPLICATE_UNVERIFIED',Date.now()+15*60_000);continue;}
    const verifiedDuplicate=confirmed.get(candidate.id);
    if(decision.duplicateOf&&!verifiedDuplicate){store.defer(date,decision.id,'DUPLICATE_UNVERIFIED',Date.now()+15*60_000);continue;}
    if(verifiedDuplicate){const accepted=store.accepted(date).map(routeExplicitCharging),target=accepted.find(x=>x.id===verifiedDuplicate&&subjectAllowed(x));if(!target||revisingIds.has(verifiedDuplicate)){store.defer(date,decision.id,'DUPLICATE_REVISION_PENDING',Date.now()+15*60_000);continue;}if(!visibleInSnapshot(date,accepted,target)&&Date.parse(candidate.publishedAt)>Date.parse(target.publishedAt)){decision={...decision,accepted:true,kind:target.kind,category:target.category,duplicateOf:null,reason:'CONFIRMED_DUPLICATE_NEWER_REPRESENTATIVE'};}else{decision.accepted=false;decision.kind=null;decision.category=null;decision.duplicateOf=verifiedDuplicate;decision.duplicateTargetHash=duplicateTargetFingerprint(target);decision.reason='CONFIRMED_DUPLICATE';deduplicated++;}}
    if(!decision.accepted&&decision.duplicateOf&&revisingIds.has(decision.duplicateOf)){store.defer(date,decision.id,'DUPLICATE_REVISION_PENDING',Date.now()+15*60_000);continue;}
    const existing=decision.accepted?titleSeen.get(titleKey(candidate.title)):null,duplicate=existing&&existing!==decision.id?existing:null;for(const [key,id] of titleSeen)if(id===candidate.id)titleSeen.delete(key);revisingIds.delete(candidate.id);store.saveJudgment(date,duplicate?{...decision,accepted:false,reason:'EXACT_TITLE_DUPLICATE',duplicateOf:duplicate}:decision,method);if(decision.accepted&&!duplicate)titleSeen.set(titleKey(candidate.title),candidate.id);processed++;
   }
   onProgress({processed,degraded,pending:pending.length-at-inputs.length});
  }
  const snapshot=buildSnapshot(date,store.accepted(date)),counts=store.status(date).counts;return {snapshot,processed,degraded,errors:[...new Set(errors)],health:store.health(),pending:store.pending(date).length,waiting:counts.filter(x=>['queued','deferred'].includes(x.status)).reduce((sum,x)=>sum+x.count,0),duplicateChecks,duplicateConfirmed,duplicateUncertain,deduplicated,aiMs:store.aiUsed(date)};
 }finally{await runtime?.stop?.();store.releaseLease('collector',owner);}
}
