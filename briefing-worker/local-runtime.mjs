import {createReadStream} from 'node:fs';
import {readFile,lstat,writeFile,unlink} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:net';
import {resolve,relative,isAbsolute,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {config} from './config.mjs';
const execute=promisify(execFile);
export function remainingTimeout(deadline,limit,now=Date.now()){if(now>=deadline)throw Error('MODEL_DEADLINE');return Math.max(1,Math.min(limit,deadline-now));}
export async function fileHash(path,{deadline=Infinity,clock=Date.now}={}){
 const check=()=>{if(clock()>=deadline)throw Error('MODEL_DEADLINE');};check();
 const hash=createHash('sha256'),stream=createReadStream(path);
 const timer=Number.isFinite(deadline)?setTimeout(()=>stream.destroy(Error('MODEL_DEADLINE')),Math.max(1,deadline-clock())):null;
 try{for await(const chunk of stream){check();hash.update(chunk);}check();return hash.digest('hex');}
 finally{if(timer)clearTimeout(timer);stream.destroy();}
}
export async function verifyRuntimeManifest({root=resolve(import.meta.dirname,'runtime'),manifest,deadline=Infinity}={}){
 if(Date.now()>=deadline)throw Error('MODEL_DEADLINE');
 const directory=await lstat(root);if(!directory.isDirectory()||directory.isSymbolicLink())throw Error('UNSAFE_RUNTIME_PATH');
 manifest??=JSON.parse(await readFile(join(root,'manifest.json'),'utf8'));
 if(!Array.isArray(manifest.files)||!manifest.files.length)throw Error('INVALID_RUNTIME_MANIFEST');
 for(const file of manifest.files){if(Date.now()>=deadline)throw Error('MODEL_DEADLINE');const path=resolve(root,file.path),rel=relative(root,path);if(!rel||rel.startsWith('..')||isAbsolute(rel))throw Error('UNSAFE_RUNTIME_PATH');let current=root;for(const part of rel.split(/[\\/]/).slice(0,-1)){current=join(current,part);const parent=await lstat(current);if(!parent.isDirectory()||parent.isSymbolicLink())throw Error('UNSAFE_RUNTIME_PATH');if(Date.now()>=deadline)throw Error('MODEL_DEADLINE');}const stat=await lstat(path);if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==file.bytes||await fileHash(path,{deadline})!==file.sha256)throw Error('RUNTIME_CHECKSUM_MISMATCH');}
 return manifest;
}
function cleanEnvironment(){const allowed=['SystemRoot','WINDIR','TEMP','TMP','PATH','PATHEXT','ComSpec','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE','LOCALAPPDATA','USERPROFILE','VK_ICD_FILENAMES','VULKAN_SDK'];return Object.fromEntries(allowed.filter(key=>process.env[key]!==undefined).map(key=>[key,process.env[key]]));}
async function reclaimOwned(ownerPath,exe,model,deadline){
 let owner;try{owner=JSON.parse(await readFile(ownerPath,'utf8'));}catch(error){if(error.code==='ENOENT')return;throw Error('INVALID_RUNTIME_OWNER');}
 if(!Number.isInteger(owner.pid)||owner.pid<=0||owner.exe!==exe||owner.model!==model||!Number.isInteger(owner.port))throw Error('INVALID_RUNTIME_OWNER');
 const ps=join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
 const script=`$ErrorActionPreference='Stop';$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${owner.pid}';if($null-eq$p){'null'}else{@{path=$p.ExecutablePath;command=$p.CommandLine;created=$p.CreationDate.ToUniversalTime().ToString('o')}|ConvertTo-Json -Compress}`;
 let details;try{const result=await execute(ps,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,timeout:remainingTimeout(deadline,10_000)});details=JSON.parse(result.stdout.trim());}catch{throw Error(Date.now()>=deadline?'MODEL_DEADLINE':'RUNTIME_OWNER_CHECK_FAILED');}
 if(details){if(details.path?.toLowerCase()!==exe.toLowerCase()||!details.command?.includes(model)||!details.command?.includes('--host 127.0.0.1')||!details.command?.includes(`--port ${owner.port}`)||Date.parse(details.created)!==owner.created)throw Error('RUNTIME_OWNER_MISMATCH');process.kill(owner.pid);for(let at=0;at<50;at++){try{process.kill(owner.pid,0);}catch{break;}await delay(100);}try{process.kill(owner.pid,0);throw Error('RUNTIME_OWNER_STOP_FAILED');}catch(error){if(error.message==='RUNTIME_OWNER_STOP_FAILED')throw error;}}
 await unlink(ownerPath);
}
export async function startLocalRuntime({root=resolve(import.meta.dirname,'runtime'),deadline=Date.now()+config.modelStartupMs,gpuLayers=99,threads=6}={}){
 const started=Date.now();if(started>=deadline)throw Error('MODEL_DEADLINE');const manifest=await verifyRuntimeManifest({root,deadline});
 const exe=join(root,'llama-b11669/llama-server.exe'),model=join(root,'gpt-oss-20b-MXFP4.gguf'),ownerPath=join(root,'runtime-owner.json');
 await reclaimOwned(ownerPath,exe,model,deadline);if(Date.now()>=deadline)throw Error('MODEL_DEADLINE');
 const port=await new Promise((resolvePort,reject)=>{const server=createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const value=server.address().port;server.close(()=>resolvePort(value));});});
 const apiKey=randomUUID(),endpoint=`http://127.0.0.1:${port}`;
 const args=['-m',model,'--alias','daily-briefing-judge','--host','127.0.0.1','--port',String(port),'--api-key',apiKey,'-c','8192','-np','1','-ngl',String(gpuLayers),'-t',String(threads),'--reasoning','auto','--reasoning-format','deepseek','--reasoning-effort','low','--reasoning-budget','256','--no-webui'];
 remainingTimeout(deadline,1);
 const child=spawn(exe,args,{cwd:join(root,'llama-b11669'),windowsHide:true,env:cleanEnvironment(),stdio:['ignore','ignore','pipe']});let exited=false,startError=false,stderrBytes=0;child.once('exit',()=>{exited=true;});child.once('error',()=>{startError=true;});child.stderr.on('data',chunk=>{stderrBytes+=chunk.length;});
 // A crash-safe owner is recorded with executable creation time, never the API key.
 const ps=join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
 const script=`$ErrorActionPreference='Stop';(Get-CimInstance Win32_Process -Filter 'ProcessId=${child.pid}').CreationDate.ToUniversalTime().ToString('o')`;
 let ownerWritten=false;
 const stop=async()=>{if(!exited&&!startError){child.kill();await Promise.race([new Promise(done=>child.once('exit',done)),delay(10_000)]);if(!exited)throw Error('MODEL_STOP_FAILED');}if(ownerWritten)await unlink(ownerPath).catch(error=>{if(error.code!=='ENOENT')throw error;});};
 try{
  if(!child.pid)throw Error('MODEL_START_FAILED');const result=await execute(ps,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,timeout:remainingTimeout(deadline,10_000)});
  await writeFile(ownerPath,JSON.stringify({pid:child.pid,exe,model,port,created:Date.parse(result.stdout.trim())}),{flag:'wx',mode:0o600});ownerWritten=true;
  while(Date.now()<Math.min(deadline,started+config.modelStartupMs)){
   if(exited||startError)throw Error('MODEL_START_FAILED');
   try{const response=await fetch(endpoint+'/health',{headers:{authorization:`Bearer ${apiKey}`},signal:AbortSignal.timeout(Math.max(1,Math.min(1500,deadline-Date.now())))});if(response.ok){
    const props=await(await fetch(endpoint+'/props',{headers:{authorization:`Bearer ${apiKey}`},signal:AbortSignal.timeout(remainingTimeout(deadline,5000))})).json();const template=JSON.stringify(props.chat_template??'');if(!template.includes('<|start|>'))throw Error('HARMONY_TEMPLATE_MISSING');
    return {endpoint,apiKey,pid:child.pid,backend:gpuLayers?'Vulkan':'CPU',startupMs:Date.now()-started,model:manifest.model,templateHash:createHash('sha256').update(template).digest('hex'),stop,diagnostics:()=>({stderrBytes})};
   }}catch(error){if(error.message==='HARMONY_TEMPLATE_MISSING')throw error;}
   await delay(300);
  }throw Error('MODEL_START_TIMEOUT');
 }catch(error){await stop();throw error;}
}
