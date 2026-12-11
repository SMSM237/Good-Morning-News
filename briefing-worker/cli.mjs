import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {parseEnv} from 'node:util';
import {Store} from './store.mjs';
import {dataDirectory,config} from './config.mjs';
import {collectEdition,buildSnapshot} from './pipeline.mjs';
import {scheduleWindow,koreaDate} from './schedule-policy.mjs';
import {startLocalRuntime} from './local-runtime.mjs';
import {createLocalJudge} from './judge.mjs';
import {createDuplicateVerifier} from './duplicate-verifier.mjs';
import {publishEdition} from './publication.mjs';
const args=process.argv.slice(2),mode=args[0]??'status';
const option=name=>{const at=args.indexOf(name);return at<0?undefined:args[at+1];};
const date=option('--date')??koreaDate(),manual=args.includes('--manual'),minutes=Number(option('--minutes')??10);
if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('INVALID_DATE');
await mkdir(dataDirectory,{recursive:true});const store=new Store(join(dataDirectory,'state.sqlite'));
async function atomicJson(path,value){const temp=`${path}.${process.pid}.tmp`;await writeFile(temp,JSON.stringify(value,null,2),{mode:0o600});await rename(temp,path);}
let runtime;
try{
 if(mode==='status'){console.log(JSON.stringify(store.status(date)));}
 else if(['prepare','recover','collect'].includes(mode)){
  const window=scheduleWindow(mode==='collect'?'prepare':mode,Date.now(),{manual,minutes});
  if(window.date!==date&&!manual)throw Error('EDITION_DATE_MISMATCH');
  if(!window.canCollect){await atomicJson(join(dataDirectory,`${date}.${mode}.status.json`),{ok:false,code:'OUTSIDE_COLLECTION_WINDOW',at:new Date().toISOString()});process.exitCode=0;}
  else{
   const result=await collectEdition({date,store,deadline:window.heavyDeadline,startJudge:async({deadline})=>{runtime=await startLocalRuntime({deadline});return {...runtime,judge:createLocalJudge(runtime),verifyDuplicates:createDuplicateVerifier(runtime)};}});
   await atomicJson(join(dataDirectory,`${date}.snapshot.json`),result.snapshot);
   let receipt=null,publicationError=null;
   if(!args.includes('--no-publish')&&(result.snapshot.news||result.snapshot.automotive)){
    const env={...parseEnv(await readFile(resolve(import.meta.dirname,'../.env.local'),'utf8')),...process.env};
    try{receipt=await publishEdition({snapshot:result.snapshot,env,deadline:window.publishDeadline});store.saveReceipt(date,receipt);await atomicJson(join(dataDirectory,`${date}.receipt.json`),receipt);}catch(error){publicationError=/^[A-Z0-9_]+$/.test(error.message)?error.message:'PUBLICATION_FAILED';}
   }
   const status={ok:!!(result.snapshot.news||result.snapshot.automotive)&&!publicationError,at:new Date().toISOString(),mode,counts:result.snapshot.counts,processed:result.processed,degraded:result.degraded,errors:result.errors,aiMs:result.aiMs,pending:result.pending,waiting:result.waiting,duplicateChecks:result.duplicateChecks,duplicateConfirmed:result.duplicateConfirmed,duplicateUncertain:result.duplicateUncertain,deduplicated:result.deduplicated,publication:receipt?'verified':args.includes('--no-publish')?'not-requested':publicationError??'no-current-items'};
   await atomicJson(join(dataDirectory,`${date}.${mode}.status.json`),status);console.log(JSON.stringify(status));if(publicationError)process.exitCode=1;
   const cutoff=new Date(`${date}T00:00:00Z`);cutoff.setUTCDate(cutoff.getUTCDate()-config.retentionDays);store.prune(cutoff.toISOString().slice(0,10));
  }
 }else if(mode==='snapshot'){
  const snapshot=buildSnapshot(date,store.accepted(date));await atomicJson(join(dataDirectory,`${date}.snapshot.json`),snapshot);console.log(JSON.stringify({ok:true,counts:snapshot.counts,generatedAt:snapshot.generatedAt}));
 }else if(mode==='publish'){
  // Revalidate persisted checkpoints with today's code; never trust an older staged file.
  const snapshot=buildSnapshot(date,store.accepted(date));await atomicJson(join(dataDirectory,`${date}.snapshot.json`),snapshot);const env={...parseEnv(await readFile(resolve(import.meta.dirname,'../.env.local'),'utf8')),...process.env};const receipt=await publishEdition({snapshot,env});store.saveReceipt(date,receipt);await atomicJson(join(dataDirectory,`${date}.receipt.json`),receipt);console.log(JSON.stringify({ok:true,counts:receipt.counts,verifiedAt:receipt.verifiedAt}));
 }else throw Error('INVALID_COMMAND');
}catch(error){const code=/^[A-Z0-9_]+$/.test(error.message)?error.message:'WORKER_FAILED';console.error(JSON.stringify({ok:false,code,at:new Date().toISOString()}));await atomicJson(join(dataDirectory,`${date}.${mode}.status.json`),{ok:false,code,at:new Date().toISOString()});process.exitCode=1;}
finally{await runtime?.stop?.();store.close();}
