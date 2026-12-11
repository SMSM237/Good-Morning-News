import {createHash} from 'node:crypto';
import type {SupabaseClient} from '@supabase/supabase-js';
import {categoryKeys,type CategoryKey} from './categories';
import {automotiveCategoryCatalog} from './briefing-types';
import {canonicalizeSourceUrl} from './digest';

type Row=Record<string,unknown>;
type ContentKind='news'|'automotive';
type NormalizedItem={category:string;rank?:number;id?:string;type?:'automotive';title:string;publisher:string;sourceUrl:string;publishedAt:string|null};
const ascii=(a:string,b:string)=>a<b?-1:a>b?1:0;
const iso=(value:unknown)=>{if(typeof value!=='string'||!Number.isFinite(Date.parse(value)))throw Error('INVALID_STORED_TIME');return new Date(value).toISOString();};
function text(value:unknown,name:string){if(typeof value!=='string'||!value.trim())throw Error(`INVALID_STORED_${name}`);return value.trim();}
function sourceUrl(value:unknown){const url=new URL(text(value,'URL'));if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw Error('INVALID_STORED_URL');return canonicalizeSourceUrl(url.href);}
function normalizeItem(kind:ContentKind,row:Row):NormalizedItem{
 const category=text(row.category,'CATEGORY'),title=text(row.title,'TITLE'),publisher=text(row.publisher,'PUBLISHER');
 const publishedAt=row.publishedAt??row.published_at;
 const fields={title,publisher,sourceUrl:sourceUrl(row.sourceUrl??row.source_url),publishedAt:publishedAt===null||publishedAt===undefined?null:iso(publishedAt)};
 if(kind==='news'){
  if(!categoryKeys.includes(category as CategoryKey)||!Number.isInteger(row.rank)||(row.rank as number)<1||(row.rank as number)>10)throw Error('INVALID_STORED_NEWS');
  return {category,rank:row.rank as number,...fields};
 }
 if(!automotiveCategoryCatalog.some(value=>value.key===category)||row.type!=='automotive'||!fields.publishedAt)throw Error('INVALID_STORED_AUTOMOTIVE');
 return {id:text(row.id,'ID'),type:'automotive',category,...fields};
}
export function componentContentHash(kind:ContentKind,items:readonly Row[]):string{
 const normalized=items.map(row=>normalizeItem(kind,row));
 normalized.sort(kind==='news'?(a,b)=>ascii(a.category,b.category)||(a.rank??0)-(b.rank??0):(a,b)=>ascii(a.id??'',b.id??''));
 return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}
export function validEditionDate(value:unknown):value is string{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const at=Date.parse(`${value}T00:00:00Z`);return Number.isFinite(at)&&new Date(at).toISOString().slice(0,10)===value;
}
function koreaDate(timestamp:string){return new Date(Date.parse(timestamp)+9*3600_000).toISOString().slice(0,10);}
export class BriefingStatusError extends Error{
 constructor(public readonly status:401|502,public readonly code:string){super(code);}
}
/** Authenticates before any content query. No service-role key, writes or subscription data. */
export async function readBriefingStatus(client:SupabaseClient,editionDate:string,token:string){
 const signal=AbortSignal.timeout(15_000);
 const auth=await client.rpc('check_briefing_token',{p_token:token}).abortSignal(signal);
 if(auth.error){
  if(auth.error.message.toLowerCase().includes('unauthorized'))throw new BriefingStatusError(401,'UNAUTHORIZED');
  throw new BriefingStatusError(502,'BACKEND_UNAVAILABLE');
 }
 if(auth.data!==true)throw new BriefingStatusError(401,'UNAUTHORIZED');
 const [newsResult,autoResult]=await Promise.all([
  client.from('digests').select('id,digest_date,generated_at,status,article_count').eq('digest_date',editionDate).not('published_at','is',null).abortSignal(signal).maybeSingle(),
  client.from('latest_feeds').select('kind,generated_at,status,items').eq('kind','automotive').abortSignal(signal).maybeSingle(),
 ]);
 if(newsResult.error||autoResult.error)throw new BriefingStatusError(502,'BACKEND_UNAVAILABLE');
 let news=null,automotive=null;
 if(newsResult.data){
  const row=newsResult.data as Row;
  const result=await client.from('articles').select('category,rank,title,publisher,source_url,published_at').eq('digest_id',row.id).order('category').order('rank').limit(81).abortSignal(signal);
  if(result.error)throw new BriefingStatusError(502,'BACKEND_UNAVAILABLE');
  const items=(result.data??[]) as Row[];
  if(row.digest_date!==editionDate||!['complete','partial','failed'].includes(String(row.status))||items.length!==row.article_count||items.length>80)throw Error('INCONSISTENT_STORED_NEWS');
  const categoryCounts=Object.fromEntries(categoryKeys.map(key=>[key,items.filter(item=>item.category===key).length]));
  news={generatedAt:iso(row.generated_at),count:items.length,categoryCounts,status:row.status,hash:componentContentHash('news',items)};
 }
 if(autoResult.data){
  const row=autoResult.data as Row,generatedAt=iso(row.generated_at);
  if(koreaDate(generatedAt)===editionDate){
   if(row.kind!=='automotive'||!['ready','partial'].includes(String(row.status))||!Array.isArray(row.items))throw Error('INCONSISTENT_STORED_AUTOMOTIVE');
   automotive={generatedAt,count:row.items.length,status:row.status,hash:componentContentHash('automotive',row.items as Row[])};
  }
 }
 return {ok:true,editionDate,news,automotive};
}
