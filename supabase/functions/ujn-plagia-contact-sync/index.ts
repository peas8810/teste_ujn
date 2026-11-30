// Brain receives only authenticated, confirmed PlagIA accounts.
const sourceURL='https://cfdikpaezzmxgnenzbep.supabase.co';
const sourceKey=Deno.env.get('PLAGIA_SOURCE_PUBLIC_KEY') || 'sb_publishable_2MFHIifksKF12QOg4pFgtw_C2X3OF_z';
const url=Deno.env.get('SUPABASE_URL')!,key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
Deno.serve(async(req)=>{if(req.method!=='POST')return reply({error:'method'},405);try{
 const token=req.headers.get('Authorization');if(!token?.startsWith('Bearer ')||token.length>8192)return reply({error:'unauthorized'},401);
 const auth=await fetch(sourceURL+'/auth/v1/user',{headers:{apikey:sourceKey,Authorization:token},signal:AbortSignal.timeout(8000)});if(!auth.ok)return reply({error:'unauthorized'},401);
 const u=await auth.json();const phone=u.user_metadata?.plagia_whatsapp;const notice=u.user_metadata?.plagia_contact_notice;
 if(typeof u.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(u.id)||typeof u.email!=='string'||!u.email_confirmed_at)return reply({error:'unconfirmed'},403);
 if(typeof phone!=='string'||!/^\+[1-9][0-9]{7,14}$/.test(phone)||notice!=='2026-11-30-v1')return reply({error:'contact_required'},422);
 const r=await fetch(url+'/rest/v1/ujn_plagia_contacts?on_conflict=plagia_user_id',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({plagia_user_id:u.id,email:u.email,phone_e164:phone,source:'plagia',email_confirmed_at:u.email_confirmed_at,updated_at:new Date().toISOString()}),signal:AbortSignal.timeout(8000)});
 return r.ok?reply({synced:true}):reply({error:'sync_unavailable'},503);
 }catch{return reply({error:'sync_unavailable'},503)}});
