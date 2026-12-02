const base=Deno.env.get('SUPABASE_URL')!, key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const origin='https://peas8810.github.io';
const template='ujn_retorno_atendimento_servico_ptbr';
const body='Recebemos sua solicitação de atendimento sobre {{1}}. A equipe da Editora UJN está disponível para dar continuidade ao seu pedido. Responda a esta mensagem para conversar com um atendente.';
const names:Record<string,string>={academy:'Academy',editora:'Editora UJN',plagia:'PlagIA'};
const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type','cache-control':'no-store'};
const reply=(v:unknown,status=200)=>Response.json(v,{headers,status});
async function request(url:string,options:RequestInit={}){
 return fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(12000)});
}
async function db(path:string,method='GET',data?:unknown){
 const r=await request(base+'/rest/v1/'+path,{method,headers:{apikey:key,authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify(data)});
 if(!r.ok)throw Error('database');
 return r.status===204?null:r.json();
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST'||req.headers.get('origin')!==origin)return reply({error:'Origem inválida.'},403);
 try{
  const auth=req.headers.get('authorization')||'';
  const user=await request(base+'/auth/v1/user',{headers:{apikey:key,authorization:auth}});
  if(!user.ok)return reply({error:'Entre novamente.'},401);
  const {id,is_anonymous}=await user.json();
  const {action,service,phone,evidence,request_id}=await req.json();
  if(is_anonymous||!Object.hasOwn(names,service)||!/^\+[1-9]\d{7,14}$/.test(phone)||!['preview','send'].includes(action))return reply({error:'Solicitação inválida.'},422);
  if(await db('rpc/ujn_access','POST',{p_user:id,p_service:service})!==true)return reply({error:'Sem acesso ao serviço.'},403);
  const value=encodeURIComponent(phone);
  let registered=false;
  if(service==='plagia'){
   const r=await request('https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-plagia-contacts-admin?phone='+value,{headers:{authorization:auth,'x-ujn-public-key':req.headers.get('apikey')||''}});
   if(!r.ok)throw Error('cadastro');
   registered=(await r.json()).contacts.some((x:any)=>x.phone_e164===phone);
  }else if(service==='academy'){
   registered=(await db('academy_profiles?select=user_id&whatsapp_phone=eq.'+value+'&limit=1')).length>0;
  }else{
   registered=(await db('ujn_book_submission_contacts?select=protocol&whatsapp=eq.'+value+'&limit=1')).length>0;
  }
  if(!registered)return reply({error:'Este número não consta no serviço selecionado.'},422);
  const [channel]=await db('ujn_channels?select=id&enabled=eq.true&template_name=eq.ujn_editorial_update_ptbr&limit=1');
  if(!channel)return reply({error:'Canal desativado.'},503);
  const cfg=await db('rpc/ujn_channel_config','POST',{p_id:channel.id});
  const graph='https://graph.facebook.com/'+cfg.graph_version+'/';
  const metaHeaders={authorization:'Bearer '+cfg.secrets.token,'content-type':'application/json'};
  const r=await request(graph+'3651264028360457/message_templates?name='+template+'&fields=name,status,language,category,components',{headers:metaHeaders});
  if(!r.ok)throw Error('meta');
  const t=(await r.json()).data?.find((x:any)=>x.name===template&&x.language==='pt_BR');
  const ready=t?.status==='APPROVED'&&t.category==='UTILITY'&&t.components?.length===1&&t.components[0].text===body;
  const [last]=await db('ujn_operator_invites?select=state,created_at&phone=eq.'+value+'&service=eq.'+service+'&order=created_at.desc&limit=1');
  const info={ready,status:t?.status||'INDISPONÍVEL',preview:body.replace('{{1}}',names[service]),last};
  if(action==='preview')return reply(info);
  if(!ready)return reply({error:'O modelo de atendimento ainda não está liberado pela Meta.',...info},409);
  if(typeof evidence!=='string'||evidence.trim().length<5||evidence.length>350||!/^\w{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(request_id))return reply({error:'Informe onde o contato solicitou o retorno por WhatsApp.'},422);
  const reserved=await db('rpc/ujn_reserve_operator_invite','POST',{p_id:request_id,p_phone:phone,p_service:service,p_operator:id,p_evidence:evidence.trim()});
  if(!reserved)return reply({error:'Já existe uma abertura recente para este contato. Atualize o atendimento.'},409);
  const save=(state:string,provider_id:string|null=null)=>db('ujn_operator_invites?id=eq.'+request_id,'PATCH',{state,provider_id});
  let sent;
  try{sent=await request(graph+cfg.phone_number_id+'/messages',{method:'POST',headers:metaHeaders,body:JSON.stringify({messaging_product:'whatsapp',to:phone.slice(1),type:'template',template:{name:template,language:{code:'pt_BR'},components:[{type:'body',parameters:[{type:'text',text:names[service]}]}]}})});}catch{await save('UNKNOWN');return reply({error:'Envio sem confirmação da Meta.'},503);}
  const result=await sent.json().catch(()=>({}));
  if(!sent.ok||!result.messages?.[0]?.id){await save(sent.status>=500?'UNKNOWN':'FAILED');return reply({error:'A Meta não confirmou o envio.'},502);}
  await save('ACCEPTED',result.messages[0].id);
  return reply({ok:true});
 }catch{return reply({error:'Não foi possível verificar o atendimento agora.'},503);}
});
