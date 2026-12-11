// Similarity only retrieves candidate context for the local judge; it must
// never remove or label an article as a duplicate by itself.
const compact = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');

function grams(value,size){
 const chars=[...compact(value)], result=new Set();
 for(let i=0;i<=chars.length-size;i++)result.add(chars.slice(i,i+size).join(''));
 return result;
}
function dice(a,b){if(!a.size||!b.size)return 0;let shared=0;for(const value of a)if(b.has(value))shared++;return 2*shared/(a.size+b.size);}
function numericFacts(value){
 return new Set((String(value??'').normalize('NFKC').toLocaleLowerCase().match(/\d+(?:[.,]\d+)?\s*(?:%|조|억|만|명|건|분기|개월|년|월|일|상)?/gu)??[]).map(x=>x.replace(/\s+/gu,'')));
}
function titleFeatures(value){return {two:grams(value,2),three:grams(value,3),numbers:numericFacts(value)};}
function similarity(a,b){
 let sharedNumbers=0;for(const item of a.numbers)if(b.numbers.has(item))sharedNumbers++;
 const lexical=dice(a.two,b.two)*0.65+dice(a.three,b.three)*0.35;
 // Numbers help retrieval, not adjudication: different figures may reflect
 // follow-up events, and a coincidental shared number alone is not enough.
 return lexical<0.10 ? 0 : lexical+Math.min(sharedNumbers,2)*0.12;
}

/**
 * Return at most six accepted articles as context for a set of candidates.
 * Every candidate gets its own ranked list, then lists are interleaved. A
 * provisional result from an earlier successful split is always preserved
 * first, subject only to the same total limit. Inputs and prior are not mutated.
 */
export function selectDuplicateContext(candidates,prior,{limit=6,provisional=[]}={}){
 const max=Number.isFinite(limit)?Math.min(6,Math.max(0,Math.floor(limit))):6;
 if(!max||!Array.isArray(candidates)||!Array.isArray(prior)||!Array.isArray(provisional))return [];
 const inputIds=new Set(candidates.map(x=>x?.id));
 const selected=[],seen=new Set(inputIds);
 const add=value=>{if(!value||!value.id||!value.title||value.accepted===false||seen.has(value.id)||selected.length>=max)return false;selected.push(value);seen.add(value.id);return true;};
 for(const value of provisional)add(value);
 if(selected.length===max)return selected;
 const pool=prior.filter(x=>x&&x.id&&x.title&&x.accepted!==false&&!seen.has(x.id));
 const prepared=pool.map((value,index)=>({value,index,features:titleFeatures(value.title)}));
 const lists=candidates.filter(x=>x?.title).map(input=>{
  const features=titleFeatures(input.title);
  return prepared.map(item=>({...item,score:similarity(features,item.features)})).filter(item=>item.score>0).sort((a,b)=>b.score-a.score||a.index-b.index);
 });
 const offsets=lists.map(()=>0);
 let progress=true;
 while(selected.length<max&&progress){
  progress=false;
  for(let i=0;i<lists.length&&selected.length<max;i++){
   while(offsets[i]<lists[i].length&&seen.has(lists[i][offsets[i]].value.id))offsets[i]++;
   if(offsets[i]<lists[i].length){progress=add(lists[i][offsets[i]++].value)||progress;}
  }
 }
 return selected;
}
