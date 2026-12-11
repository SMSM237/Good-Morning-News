import {createClient} from '@supabase/supabase-js';
import {NextResponse} from 'next/server';
import {BriefingStatusError,readBriefingStatus,validEditionDate} from '@/lib/briefing-status';
import {extractBearerToken,noIndexHeaders} from '@/lib/security';
import {supabasePublishableKey,supabaseUrl} from '@/lib/supabase-config';

export const runtime='nodejs';
export const dynamic='force-dynamic';
function json(body:unknown,status=200){return NextResponse.json(body,{status,headers:noIndexHeaders()});}
export async function GET(request:Request){
 const token=extractBearerToken(request.headers.get('authorization'));
 if(!token)return json({ok:false,code:'UNAUTHORIZED'},401);
 const editionDate=new URL(request.url).searchParams.get('date');
 if(!validEditionDate(editionDate))return json({ok:false,code:'INVALID_EDITION_DATE'},400);
 try{
  const client=createClient(supabaseUrl,supabasePublishableKey,{auth:{persistSession:false,autoRefreshToken:false}});
  return json(await readBriefingStatus(client,editionDate,token));
 }catch(error){
  if(error instanceof BriefingStatusError)return json({ok:false,code:error.code},error.status);
  // Never echo RPC errors, tokens, stored source text or connection details.
  return json({ok:false,code:'INVALID_OR_UNAVAILABLE_STORED_CONTENT'},502);
 }
}
