import {config} from './config.mjs';
import {componentContentHash} from './component-hash.mjs';
function deliveryConfig(env){
 const endpoint=new URL(env.DIGEST_API_URL??'https://briefing.example.com/api/ingest');
 if(!env.DIGEST_ALLOWED_HOST||endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.hostname!==env.DIGEST_ALLOWED_HOST)throw Error('UNSAFE_PUBLICATION_ENDPOINT');
 const token=env.DIGEST_INGEST_TOKEN||env.INGEST_TOKEN;
 if(!token)throw Error('MISSING_INGEST_TOKEN');
 return {endpoint,token};
}
export async function publishEdition({snapshot,env=process.env,fetcher=fetch,deadline=Date.now()+90_000}){
 const {endpoint,token}=deliveryConfig(env),headers={authorization:`Bearer ${token}`,'content-type':'application/json'};
 const components=[['news','/api/ingest',snapshot.news],['automotive','/api/ingest-feeds',snapshot.automotive]].filter(([, ,payload])=>payload);
 if(!components.length)throw Error('NO_VALID_COMPONENT');const outcomes={};
 for(const [kind,path,payload]of components){
  if(Date.now()>=deadline){outcomes[kind]='PUBLICATION_DEADLINE';continue;}
  try{
   const response=await fetcher(new URL(path,endpoint).href,{method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(Math.max(1,Math.min(30_000,deadline-Date.now()))),body:JSON.stringify(payload)});
   if(!response.ok){outcomes[kind]=`HTTP_${response.status}`;continue;}
   const result=await response.json();outcomes[kind]=result.ok?'accepted':'rejected';
  }catch{outcomes[kind]='TRANSPORT_OUTCOME_UNKNOWN';}
 }
 const statusUrl=new URL('/api/briefing/status',endpoint);statusUrl.searchParams.set('date',snapshot.editionDate);
 const response=await fetcher(statusUrl.href,{method:'GET',headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(Math.max(1,Math.min(15_000,deadline-Date.now())))});if(!response.ok)throw Error(`READBACK_HTTP_${response.status}`);const status=await response.json();if(!status.ok||status.editionDate!==snapshot.editionDate)throw Error('READBACK_EDITION_MISMATCH');
 const verified={};for(const [kind,,payload]of components){const items=kind==='news'?payload.articles:payload.items,count=items.length,expectedHash=componentContentHash(kind,items);const remote=status[kind];if(remote&&Date.parse(remote.generatedAt)===Date.parse(payload.generatedAt)&&remote.count===count&&remote.hash===expectedHash)verified[kind]={generatedAt:remote.generatedAt,count:remote.count,hash:remote.hash};}
 if(!Object.keys(verified).length)throw Error('READBACK_COMPONENT_MISMATCH');
 return {version:config.version,editionDate:snapshot.editionDate,generatedAt:snapshot.generatedAt,verifiedAt:new Date().toISOString(),components:verified,counts:{news:verified.news?.count??0,automotive:verified.automotive?.count??0},partial:Object.keys(verified).length<components.length,outcomes};
}
