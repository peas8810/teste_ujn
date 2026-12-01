import {authenticated} from '../academy-chat/backend.ts';
import {api,rpc,id,esc,agent,contact,conversation,incoming,dispatch,dispatchPending,hash,BASE,boundedBytes,editorOjsSearch} from './shared.ts';
import {SERVICES,validQuestions} from './engine.mjs';
Deno.serve(async req=>{
 const reqOrigin=req.headers.get('origin');
 const allowedOrigin=reqOrigin==='https://peas8810.github.io'?'https://peas8810.github.io':'https://www.protocolo.me';
 const headers={'content-type':'application/json','access-control-allow-origin':allowedOrigin,'access-control-allow-headers':'authorization,apikey,content-type,x-client-info','access-control-allow-methods':'POST,OPTIONS','cache-control':'no-store','vary':'Origin'};
 const out=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers});
 if(req.method==='OPTIONS')return new Response(null,{headers});if(req.method!=='POST')return out({error:'Método inválido'},405);
 let u;try{u=await authenticated(req);}catch{return out({error:'Entre na sua conta.'},401);}
 try{
 let b:any,file:any;const type=req.headers.get('content-type')||'';
 if(type.includes('multipart/form-data')){const bytes=await boundedBytes(new Response(req.body,{headers:req.headers}),10600000),form=await new Response(bytes,{headers:{'content-type':type}}).formData();b={action:'message',service:form.get('service'),event_id:form.get('event_id'),text:''};const f=form.get('file');if(!(f instanceof File))throw Error('Escolha um arquivo.');file={name:f.name,bytes:async()=>new Uint8Array(await f.arrayBuffer())};}
 else b=JSON.parse(new TextDecoder().decode(await boundedBytes(new Response(req.body,{headers:req.headers}),24000)));
 const uid=u.id,superuser=await agent(uid);
 const allowed=superuser?Object.keys(SERVICES):(await api('/rest/v1/ujn_agents?select=service_id&user_id=eq.'+uid+'&enabled=eq.true')).map((r:any)=>r.service_id);
 const access=async(cid:string)=>{const c=await conversation(cid);if(allowed.includes(c.service_id))return {c,operator:true};const owner=(await api('/rest/v1/ujn_contacts?select=user_id&id=eq.'+c.contact_id))[0];if(owner?.user_id!==uid)throw Error('Acesso restrito.');return {c,operator:false};};
 if(b.action==='editorial_search'){
  if(!superuser)return out({error:'admin_required'},403);
  if(!['REMUNOM','RSV','RJNM','JIRRS','NEXUS'].includes(b.journal)||typeof b.query!=='string'||b.query.trim().length<2||b.query.length>120)return out({error:'invalid_search'},422);
  const result=await editorOjsSearch(uid,b.journal,b.query.trim());
  if(!result||result.error)return out({error:'OJS editorial indisponível ou credencial sem autorização de leitura.'},502);
  return out({journal:b.journal,...result});
 }
 if(b.action==='bootstrap')return out({services:await api('/rest/v1/ujn_services?select=id,name,welcome,knowledge&enabled=eq.true'),allowed,superuser,user_id:uid});
 if(b.action==='list'){
  const columns='id,service_id,state,assigned_to,revision,created_at,updated_at';
  if(b.operator){
   if(!allowed.length)throw Error('Acesso restrito.');
   const rows=await api('/rest/v1/ujn_conversations?select='+columns+',contact_id&service_id=in.('+allowed.join(',')+')&order=updated_at.desc&limit=200');
   const ids=[...new Set(rows.map((x:any)=>x.contact_id).filter(Boolean))];
   const persons=ids.length?await api('/rest/v1/ujn_contacts?select=id,phone&id=in.('+ids.join(',')+')'):[];
   const phones=new Map(persons.map((x:any)=>[x.id,x.phone]));
   return out({conversations:rows.map((x:any)=>({...x,phone:phones.get(x.contact_id)||null}))});
  }
  const cid=await contact(uid);return out({conversations:await api('/rest/v1/ujn_conversations?select='+columns+'&contact_id=eq.'+cid+'&order=updated_at.desc&limit=100')});
 }
 if(b.action==='operator_contacts'){
  if(!allowed.length)throw Error('Acesso restrito.');
  const rows=await api('/rest/v1/ujn_conversations?select=id,contact_id,service_id,state,revision,updated_at&service_id=in.('+allowed.join(',')+')&order=updated_at.desc&limit=250');
  const ids=[...new Set(rows.map((r:any)=>r.contact_id).filter(Boolean))];
  const persons=ids.length?await api('/rest/v1/ujn_contacts?select=id,user_id,phone,created_at&id=in.('+ids.join(',')+')'):[];
  const map=new Map(persons.map((x:any)=>[x.id,x]));
  const grouped=new Map();
  for(const c of rows){
   const person:any=map.get(c.contact_id)||{};
   const key=c.contact_id;
   const item=grouped.get(key)||{contact_id:key,identity_verified:!!person.user_id,academy_user_id:person.user_id||null,
     masked_phone:typeof person.phone==='string'?'•••'+person.phone.slice(-4):null,
     phone:typeof person.phone==='string'?person.phone:null,
     services:[],cases:[],last_activity:c.updated_at};
   if(!item.services.includes(c.service_id))item.services.push(c.service_id);
   item.cases.push({id:c.id,service_id:c.service_id,state:c.state,revision:c.revision,updated_at:c.updated_at});
   grouped.set(key,item);
  }
  return out({contacts:[...grouped.values()].slice(0,150),total:grouped.size,masked:true});
 }
 if(b.action==='operator_overview'){
  if(!allowed.length)throw Error('Acesso restrito.');
  const rows=await api('/rest/v1/ujn_conversations?select=id,service_id,state,updated_at&service_id=in.('+allowed.join(',')+')&limit=500');
  const count=(k:string,v:string)=>rows.filter((c:any)=>c[k]===v).length;
  const editorial = allowed.includes('revistas')
   ? await api('/rest/v1/ujn_wa_editorial_outcomes_v?select=*').then((items:any[])=>items[0]||null).catch(()=>null)
   : null;
  return out({editorial,counts:{conversations:rows.length,waiting:count('state','WAITING'),human:count('state','HUMAN'),bot:count('state','BOT'),closed:count('state','CLOSED')},
    by_service:Object.fromEntries(allowed.map((x:string)=>[x,rows.filter((c:any)=>c.service_id===x).length])),snapshot_at:new Date().toISOString()});
 }
 if(b.action==='detail'){
  const {c,operator}=await access(id(b.id));const msgs=await api('/rest/v1/ujn_messages?select=id,sender,body,payload,created_at&conversation_id=eq.'+c.id+(operator?'':'&sender=neq.NOTE')+'&order=created_at.desc&limit=100');
  const attachments=await api('/rest/v1/ujn_attachments?select=id,file_name,mime,created_at&conversation_id=eq.'+c.id+'&order=created_at.asc');
  const deliveries=operator&&msgs.length?await api('/rest/v1/ujn_outbox?select=id,message_id,state,attempts,error&message_id=in.('+msgs.map((x:any)=>x.id).join(',')+')'):[];
  const registered=await api('/rest/v1/ujn_contacts?select=phone&id=eq.'+c.contact_id+'&limit=1');
  const phone=registered[0]?.phone||null;
  return out({conversation:{id:c.id,service_id:c.service_id,state:c.state,assigned_to:c.assigned_to,revision:c.revision,
    ...(operator?{phone}:{} )},messages:msgs.reverse(),attachments,deliveries,operator});
 }
 if(b.action==='file'){
  const a=(await api('/rest/v1/ujn_attachments?select=*&id=eq.'+id(b.id)))[0];if(!a)throw Error('Arquivo não encontrado.');await access(a.conversation_id);
  const r=await api('/storage/v1/object/sign/ujn-atendimento/'+a.file_path,'POST',{expiresIn:300}),path=r.signedURL||r.signedUrl;if(!path?.startsWith('/object/sign/'))throw Error('Arquivo indisponível.');return out({url:BASE+'/storage/v1'+path});
 }
 if(b.action==='message'){
  id(b.event_id);if(typeof b.text!=='string'||b.text.length>2500)throw Error('Mensagem muito longa.');const cid=await contact(uid);
  const result=await incoming(cid,b.service,'web:'+uid+':'+b.event_id,b.text,uid,null,file);return out(result);
 }
 if(b.action==='operator'){
  const conversationId=id(b.id),eventKey='agent:'+uid+':'+id(b.event_id);
  const result=await rpc('ujn_operator_action',{p_user:uid,p_id:conversationId,p_action:b.operation,p_revision:Number(b.revision),p_text:String(b.text||''),p_target:b.target||null,p_event:eventKey});
  if(b.operation==='reply'){
   const messages=await api('/rest/v1/ujn_messages?select=id,event_key,sender,conversation_id&event_key=eq.'+esc(eventKey)+'&limit=2');
   if(messages.length===1&&messages[0].event_key===eventKey&&messages[0].sender==='AGENT'&&messages[0].conversation_id===conversationId){
    const rows=await api('/rest/v1/ujn_outbox?select=id&message_id=eq.'+messages[0].id+'&limit=2');
    if(rows.length===1)result.delivery=await dispatchPending(rows[0].id);
   }
  }
  return out(result);
 }
 if(b.action==='retry'){
  const o=(await api('/rest/v1/ujn_outbox?select=message_id&id=eq.'+id(b.id)))[0];if(!o)throw Error('Envio não encontrado.');const m=(await api('/rest/v1/ujn_messages?select=conversation_id&id=eq.'+o.message_id))[0];const {c,operator}=await access(m.conversation_id);if(!operator||(!superuser&&c.assigned_to!==uid))throw Error('Somente responsável pode reenviar.');return out(await dispatch(b.id));
 }
 if(b.action==='link'){
  const channels=await api('/rest/v1/ujn_channels?select=id&enabled=eq.true&limit=1');if(!channels.length)throw Error('WhatsApp ainda não ativado. Continue pelo site.');
  const token=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');await api('/rest/v1/academy_chat_links?user_id=eq.'+uid,'DELETE');await api('/rest/v1/academy_chat_links','POST',{user_id:uid,token_hash:await hash(token),token_expires:new Date(Date.now()+600000).toISOString()});return out({command:'VINCULAR '+token,expires_minutes:10});
 }
 if(b.action==='unlink'){await api('/rest/v1/academy_chat_links?user_id=eq.'+uid,'DELETE');return out({ok:true});}
 if(!superuser)throw Error('Acesso restrito.');
 if(b.action==='menu_get'){
  const rows=await api('/rest/v1/ujn_menu_settings?select=body,version,updated_at&singleton=eq.true&limit=1');
  return out({menu:rows[0]||null});
 }
 if(b.action==='menu_save'){
  if(typeof b.body!=='string'||b.body.length<80||b.body.length>3800||!Number.isInteger(b.version)||![1,2,3,4,5,6].every(n=>b.body.includes(n+'.')))

    throw Error('O menu deve conter as seis opções numeradas e ter até 3.800 caracteres.');
  const rows=await api('/rest/v1/ujn_menu_settings?singleton=eq.true&version=eq.'+b.version,'PATCH',{body:b.body,version:b.version+1,updated_at:new Date().toISOString(),updated_by:uid});
  if(!rows.length)throw Error('Menu alterado por outro administrador. Atualize antes de salvar.');
  await api('/rest/v1/ujn_audit','POST',{actor_id:uid,action:'MENU_SAVED',detail:{version:b.version+1}});
  return out({ok:true,version:b.version+1});
 }
 if(b.action==='academy_audit')return out({metrics:await rpc('ujn_academy_homologation_counts',{})});
 if(b.action==='operations_health')return out({health:await rpc('ujn_operations_health',{})});
 if(b.action==='provider_health')return out({providers:await rpc('ujn_academy_provider_health',{})});
 if(b.action==='flow_get')return out({flows:await api('/rest/v1/ujn_services?select=id,name,welcome,knowledge,questions,version&enabled=eq.true&order=name.asc')});
 if(b.action==='settings')return out({channels:await api('/rest/v1/ujn_channels?select=*'),agents:await api('/rest/v1/ujn_agents?select=*'),flows:await api('/rest/v1/ujn_services?select=*'),connectors:await api('/rest/v1/ujn_connectors?select=*')});
 if(b.action==='channel_save')return out({id:await rpc('ujn_channel_save',{p_user:uid,p_id:b.id?id(b.id):null,p_data:b.data,p_secrets:b.secrets||{}})});
 if(b.action==='agent_save'){if(!Object.hasOwn(SERVICES,b.service)||typeof b.email!=='string')throw Error('Dados inválidos.');return out({id:await rpc('ujn_agent_save',{p_user:uid,p_email:b.email,p_service:b.service,p_enabled:b.enabled===true})});}
 if(b.action==='flow_save'){
  if(!Object.hasOwn(SERVICES,b.service)||typeof b.welcome!=='string'||b.welcome.length<5||b.welcome.length>2000||typeof b.knowledge!=='string'||b.knowledge.length>8000)throw Error('Texto inválido.');validQuestions(b.questions);
  const old=(await api('/rest/v1/ujn_services?select=version&id=eq.'+b.service))[0];if(old.version!==b.version)throw Error('Outra pessoa alterou o fluxo. Atualize a página.');
  const changed=await api('/rest/v1/ujn_services?id=eq.'+b.service+'&version=eq.'+b.version,'PATCH',{welcome:b.welcome,knowledge:b.knowledge,questions:b.service==='academy'?[]:b.questions,version:old.version+1});if(!changed.length)throw Error('Conflito ao salvar. Atualize.');
  // Refresh only idle BOT conversations. Preserve any guided intake already in progress.
  const refreshed=await rpc('ujn_refresh_idle_flow',{p_service:b.service});
  await api('/rest/v1/ujn_audit','POST',{actor_id:uid,action:'FLOW_SAVED',detail:{service:b.service,version:old.version+1}});return out({ok:true,version:old.version+1,refreshed_conversations:refreshed});
 }
 if(b.action==='connector_save'){
  const url=new URL(b.base_url);if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('Informe uma URL HTTPS sem credenciais.');
  await api('/rest/v1/ujn_connectors?id=eq.articlerun','PATCH',{base_url:url.href,contract_note:String(b.note||'').slice(0,4000),mode:'DISABLED',updated_at:new Date().toISOString()});return out({ok:true});
 }
 return out({error:'Ação inválida'},400);
 }catch(e){const busy=e.message==='BUSY',rate=e.message==='RATE_LIMIT';return out({error:busy?'Uma mensagem está sendo processada. Aguarde e tente novamente.':rate?'Limite de mensagens atingido. Tente mais tarde.':String(e.message||'Não foi possível concluir.').slice(0,240)},busy?409:rate?429:400);}
});