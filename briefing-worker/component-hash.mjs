import {createHash} from 'node:crypto';
import {canonicalUrl} from './config.mjs';
const compare=(a,b)=>a<b?-1:a>b?1:0;
export function componentContentHash(kind,items){
 const rows=items.map(item=>{
  const fields={category:item.category,...(kind==='news'?{rank:item.rank}:{}),title:item.title.trim(),publisher:(item.publisher??'').trim(),sourceUrl:canonicalUrl(item.sourceUrl),publishedAt:item.publishedAt?new Date(item.publishedAt).toISOString():null};
  return kind==='news'?fields:{id:item.id,type:'automotive',category:fields.category,title:fields.title,publisher:fields.publisher,sourceUrl:fields.sourceUrl,publishedAt:fields.publishedAt};
 }).sort(kind==='news'?(a,b)=>compare(a.category,b.category)||a.rank-b.rank:(a,b)=>compare(a.id,b.id));
 return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}
