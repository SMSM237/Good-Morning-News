import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
export const root=import.meta.dirname;
export const judgmentVersion='title-judge-v4';
export const dataDirectory=resolve(root,'data');
export const categories=Object.freeze(['biotechnology','stocks','international_affairs','ai_semiconductors','economy_finance','real_estate','science_space','society_policy']);
export const autoCategories=Object.freeze(['new_cars','ev_charging','policy','safety_recalls','motorsport','events','industry']);
export const config=Object.freeze({version:1,sourceRunner:'local-title-briefing-v1',newsPerCategory:10,dailyAiMs:90*60_000,batchSize:4,maxCandidates:1200,maxStoredCandidates:4800,retentionDays:7,requestMs:7000,modelRequestMs:60_000,modelStartupMs:150_000});
export const hash=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
export const duplicateTargetFingerprint=value=>hash([value.id,value.title,value.sourceUrl,value.publishedAt??null]);
export const titleKey=value=>value.normalize('NFKC').toLocaleLowerCase().replace(/[\s\p{P}]+/gu,'');
export function canonicalUrl(value){const url=new URL(value);url.hash='';for(const key of [...url.searchParams.keys()])if(/^utm_/i.test(key)||/^(fbclid|gclid|igshid|mc_cid|mc_eid)$/i.test(key))url.searchParams.delete(key);url.searchParams.sort();if(url.pathname.length>1)url.pathname=url.pathname.replace(/\/+$/,'');return url.href;}
