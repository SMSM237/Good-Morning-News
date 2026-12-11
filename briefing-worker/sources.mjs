import {decodeHTML} from 'entities';
import {request as httpsRequest} from 'node:https';
import {Resolver} from 'node:dns/promises';
import {isIP} from 'node:net';
import {canonicalUrl,hash,config} from './config.mjs';
export const FEEDS=Object.freeze([
 {id:'newsis-latest',url:'https://www.newsis.com/RSS/sokbo.xml',publisher:'뉴시스',hosts:['www.newsis.com','newsis.com']},
 {id:'newsis-health',url:'https://www.newsis.com/RSS/health.xml',publisher:'뉴시스',hosts:['www.newsis.com','newsis.com'],categoryHints:['biotechnology']},
 {id:'newsis-international',url:'https://www.newsis.com/RSS/international.xml',publisher:'뉴시스',hosts:['www.newsis.com','newsis.com'],categoryHints:['international_affairs']},
 {id:'hankyung-latest',url:'https://www.hankyung.com/feed/all-news',publisher:'한국경제',hosts:['www.hankyung.com','hankyung.com']},
 {id:'hankyung-realestate',url:'https://www.hankyung.com/feed/realestate',publisher:'한국경제',hosts:['www.hankyung.com','hankyung.com'],categoryHints:['real_estate']},
 {id:'hankyung-it',url:'https://www.hankyung.com/feed/it',publisher:'한국경제',hosts:['www.hankyung.com','hankyung.com'],categoryHints:['ai_semiconductors']},
 {id:'hankyung-finance',url:'https://www.hankyung.com/feed/finance',publisher:'한국경제',hosts:['www.hankyung.com','hankyung.com'],categoryHints:['stocks','economy_finance']},
 {id:'etnews-science',url:'https://rss.etnews.com/20020.xml',publisher:'전자신문',hosts:['www.etnews.com','etnews.com'],categoryHints:['science_space']},
 {id:'etnews-mobility',url:'https://rss.etnews.com/17.xml',publisher:'전자신문',hosts:['www.etnews.com','etnews.com'],kindHint:'automotive'},
 {id:'motorgraph-latest',url:'https://cdn.motorgraph.com/rss/gns_allArticle.xml',publisher:'모터그래프',hosts:['www.motorgraph.com','motorgraph.com'],kindHint:'automotive'},
 {id:'autoview-latest',url:'https://www.autoview.co.kr/rss/recent/ko-kr/sitemap.xml',publisher:'오토뷰',hosts:['www.autoview.co.kr','autoview.co.kr'],kindHint:'automotive'},
]);
const MAX_BYTES=2_000_000;
const plain=value=>{let text=String(value??'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,' ');for(let i=0;i<3;i++){const next=decodeHTML(text);if(next===text)break;text=next;}return text.replace(/\s+/g,' ').trim();};
export function safeOriginalUrl(value,source){const url=new URL(canonicalUrl(value));if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.port||isIP(url.hostname)||!source.hosts.includes(url.hostname))throw Error('UNSAFE_URL');return url.href;}
function validDate(text,now){
 const iso=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.exec(text);
 const rfc=/\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s+(?:GMT|UTC|[+-]\d{4})$/i.exec(text);
 let y,m,d,h,min,s;if(iso){[,y,m,d,h,min,s]=iso.map(Number);}else if(rfc){y=+rfc[3];m='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(rfc[2].toLowerCase())+1;d=+rfc[1];h=+rfc[4];min=+rfc[5];s=+(rfc[6]||0);}else throw Error('INVALID_DATE');
 if(m<1||m>12||d<1||d>new Date(Date.UTC(y,m,0)).getUTCDate()||h>23||min>59||(s||0)>59)throw Error('INVALID_DATE');
 const value=Date.parse(text);if(!Number.isFinite(value)||value>now||value<now-72*3600_000)throw Error('OUTSIDE_WINDOW');return new Date(value).toISOString();
}
function field(xml,names){for(const name of names){const escaped=name.replace(':','\\:');const match=new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}\\s*>`,'i').exec(xml);if(match)return match[1];}return '';}
export function parseFeed(text,source,now=Date.now()){
 if(typeof text!=='string'||Buffer.byteLength(text)>MAX_BYTES)throw Error('RESPONSE_TOO_LARGE');if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('RSS_DOCTYPE_REJECTED');
 if(!/<(?:rss|feed|rdf:RDF)(?:\s|>)/i.test(text)||!/<\/(?:rss|feed|rdf:RDF)\s*>\s*$/i.test(text))throw Error('RSS_INVALID_XML');
 const values=[],seen=new Set();const entries=[...text.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1\s*>/gi)];
 for(const [,type,entry] of entries.slice(0,1000))try{
  const title=plain(field(entry,['title']));if(title.length<2||title.length>500)continue;
  const atom=type.toLowerCase()==='entry';
  const atomLink=atom?[...entry.matchAll(/<link\b([^>]*)\/?>/gi)].find(([,attrs])=>{const rel=/\brel=["']([^"']+)["']/i.exec(attrs)?.[1];return !rel||rel.toLowerCase()==='alternate';}):null;
  const raw=atom?/\bhref=["']([^"']+)["']/i.exec(atomLink?.[1]??'')?.[1]:plain(field(entry,['link']));
  if(!raw||/^[?#]/.test(raw))continue;const sourceUrl=safeOriginalUrl(new URL(decodeHTML(raw),source.url).href,source);if(seen.has(sourceUrl))continue;
  const publishedAt=validDate(plain(field(entry,atom?['published','updated']:['pubDate','dc:date'])),now);
  values.push({id:hash(sourceUrl).slice(0,32),sourceId:source.id,title,sourceUrl,publisher:source.publisher,publishedAt,excerpt:plain(field(entry,['description','summary','content:encoded','content'])).slice(0,2000),categoryHints:source.categoryHints??[],kindHint:source.kindHint??null});seen.add(sourceUrl);
 }catch{/* Reject only malformed entry. */}
 return values;
}
function publicAddress(address){if(isIP(address)===4){const [a,b]=address.split('.').map(Number);return a!==0&&a!==10&&a!==127&&a<224&&!(a===169&&b===254)&&!(a===172&&b>=16&&b<=31)&&!(a===192&&b===168)&&!(a===100&&b>=64&&b<=127);}return isIP(address)===6&&!/^(::|::1$|f[cd]|fe[89ab]|::ffff:)/i.test(address);}
export function firstResolvedAddresses(groups){return Promise.any(groups.map(group=>group.then(values=>{if(!values.length)throw Error('DNS_EMPTY');return values;})));}
async function resolvePublicHost(host,{signal}){
 const resolver=new Resolver();
 const cancel=()=>resolver.cancel();
 if(signal.aborted)throw Error('SOURCE_TIMEOUT');
 signal.addEventListener('abort',cancel,{once:true});
 try{
  // Pin the selected public address; cancel the other DNS family and all work on timeout.
  return await firstResolvedAddresses([
   resolver.resolve4(host).then(values=>values.map(address=>({address,family:4}))),
   resolver.resolve6(host).then(values=>values.map(address=>({address,family:6}))),
  ]);
 }catch(error){if(signal.aborted)throw Error('SOURCE_TIMEOUT');throw error;}
 finally{signal.removeEventListener('abort',cancel);resolver.cancel();}
}
export async function requestSource(url,{timeoutMs=config.requestMs,deadline=Date.now()+timeoutMs,redirects=0,allowedHosts,resolveHost=resolvePublicHost,requestFactory=httpsRequest,signal:outerSignal}={}){
 const controller=new AbortController();
 const abort=()=>controller.abort(Error('SOURCE_TIMEOUT'));
 const timer=setTimeout(abort,Math.max(1,deadline-Date.now()));
 outerSignal?.addEventListener('abort',abort,{once:true});
 if(outerSignal?.aborted||Date.now()>=deadline)abort();
 try{
  for(let hop=redirects;hop<=2;hop++){
   const parsed=new URL(url);
   if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.port||!allowedHosts.includes(parsed.hostname))throw Error('UNSAFE_SOURCE');
   if(controller.signal.aborted)throw Error('SOURCE_TIMEOUT');
   const addresses=await resolveHost(parsed.hostname,{all:true,signal:controller.signal});
   if(controller.signal.aborted)throw Error('SOURCE_TIMEOUT');
   if(!addresses.length||addresses.some(x=>!publicAddress(x.address)))throw Error('UNSAFE_SOURCE');
   const address=addresses.find(x=>x.family===4)??addresses[0];
   const response=await new Promise((resolve,reject)=>{
    const req=requestFactory(parsed,{signal:controller.signal,agent:false,headers:{'user-agent':'PersonalBriefing/1.0 (+public RSS reader)',accept:'application/rss+xml,application/xml,text/xml'},lookup:(host,options,callback)=>options?.all?callback(null,[address]):callback(null,address.address,address.family)},res=>{
     const chunks=[];let bytes=0;
     res.on('data',chunk=>{bytes+=chunk.length;if(bytes>MAX_BYTES){req.destroy(Error('RESPONSE_TOO_LARGE'));return;}chunks.push(chunk);});
     res.on('end',()=>resolve({status:res.statusCode,contentType:res.headers['content-type']??'',location:res.headers.location,text:Buffer.concat(chunks).toString('utf8')}));
     res.on('error',reject);res.on('aborted',()=>reject(Error('SOURCE_ABORTED')));
    });
    req.on('error',reject);req.end();
   });
   if(![301,302,303,307,308].includes(response.status))return response;
   if(hop===2)throw Error('SOURCE_REDIRECT_LIMIT');
   url=new URL(response.location,url).href;
  }
 }catch(error){if(controller.signal.aborted)throw Error('SOURCE_TIMEOUT');throw error;}
 finally{clearTimeout(timer);outerSignal?.removeEventListener('abort',abort);controller.abort();}
}
export async function discoverSources({now=Date.now(),deadline=Date.now()+25_000,feeds=FEEDS,requestFn,shouldTry=()=>true,onHealth=()=>{}}={}){
 const buckets=new Map(),health=[],seen=new Set();
 await Promise.all(feeds.map(async source=>{
  if(!shouldTry(source.id))return;let code='REQUEST_FAILED',items=[];
  for(let attempt=0;attempt<2&&Date.now()<deadline;attempt++)try{
   const timeoutMs=Math.max(1,Math.min(config.requestMs,deadline-Date.now()));let timer;const controller=new AbortController();
   const response=await Promise.race([(requestFn??requestSource)(source.url,{timeoutMs,deadline:Math.min(deadline,Date.now()+timeoutMs),signal:controller.signal,allowedHosts:[new URL(source.url).hostname,...source.hosts]}),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('SOURCE_TIMEOUT'));},timeoutMs);})]).finally(()=>{clearTimeout(timer);controller.abort();});
   if(response.status!==200)throw Error(`HTTP_${response.status}`);if(!/(?:application|text)\/(?:rss\+xml|atom\+xml|xml)(?:;|$)/i.test(response.contentType))throw Error('RSS_INVALID_CONTENT_TYPE');items=parseFeed(response.text,source,now);code=items.length?'OK':'EMPTY';break;
  }catch(error){code=/^(SOURCE_TIMEOUT|RESPONSE_TOO_LARGE|RSS_[A-Z_]+|UNSAFE_SOURCE|HTTP_\d+)$/.test(error.message)?error.message:'REQUEST_FAILED';}
  buckets.set(source.id,items.sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)));const record={sourceId:source.id,code,count:items.length};health.push(record);onHealth(record);
 }));
 const candidates=[];let index=0,remaining=true;
 while(remaining&&candidates.length<config.maxCandidates){remaining=false;for(const source of feeds){const item=buckets.get(source.id)?.[index];if(!item)continue;remaining=true;if(seen.has(item.sourceUrl))continue;seen.add(item.sourceUrl);candidates.push(item);if(candidates.length===config.maxCandidates)break;}index++;}
 return {candidates,health};
}
