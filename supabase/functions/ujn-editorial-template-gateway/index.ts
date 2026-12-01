import { academyReminderHandler, graphRequest } from "./academy-reminders.ts";

const BASE=Deno.env.get("SUPABASE_URL")||"",SR=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
async function rest(path:string,method="GET",body?:unknown){
 const r=await fetch(BASE+"/rest/v1/"+path,{
  method,headers:{apikey:SR,authorization:"Bearer "+SR,"content-type":"application/json"},
  body:body===undefined?undefined:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(7000)
 });
 if(!r.ok)throw Error("CENTRAL_DB_"+r.status);
 return r.status===204?[]:r.json();
}
async function rpc(name:string,args:unknown){return rest("rpc/"+name,"POST",args)}
async function api(path:string){return rest(path.replace(/^\/rest\/v1\//,""))}

const LAB="https://leytqsyfrmzhectatcqm.supabase.co";
const reply=(status:number,data:unknown)=>Response.json(data,{status,headers:{"cache-control":"no-store","x-content-type-options":"nosniff"}});
const phone=/^[1-9][0-9]{7,14}$/;
const journals=new Set(["REMUNOM","RSV","RJNM","JIRRS","NEXUS"]);
const eventLabels:Record<string,string>={
 submission_received:"Submissão recebida",
 activation_confirmed:"Notificações editoriais ativadas",
 editor_assigned:"Editor designado",
 review_started:"Avaliação iniciada",
 review_round_created:"Nova rodada de avaliação",
 review_requested:"Revisão solicitada",
 review_completed:"Parecer recebido pela equipe editorial",
 revision_requested:"Correções solicitadas",
 revision_submitted:"Correções recebidas",
 editor_message_available:"Nova comunicação editorial",
 author_message_available:"Nova mensagem disponível",
 editorial_decision:"Decisão editorial registrada",
 accepted:"Artigo aceito",
 declined:"Decisão editorial registrada",
 copyediting_started:"Editoração iniciada",
 production_started:"Produção iniciada",
 proof_requested:"Prova disponível para conferência",
 proof_approved:"Prova aprovada",
 published:"Artigo publicado",
 publication_updated:"Publicação atualizada",
 withdrawn:"Submissão atualizada",
 other_activity:"Movimentação editorial registrada"
};
const dispatchAcademyReminders = academyReminderHandler(rest);
Deno.serve(async req=>{
 if(req.method!=="POST"||req.headers.has("origin"))return reply(403,{error:"internal_only"});
 if(Number(req.headers.get("content-length")||0)>3000)return reply(413,{error:"body_too_large"});
 if(req.headers.has("x-ujn-academy-scheduler"))return dispatchAcademyReminders(req);
 try{
  const supplied=req.headers.get("x-ujn-editorial-bridge")||"";
  if(!/^[a-f0-9]{64}$/.test(supplied))return reply(403,{error:"invalid_auth"});
  const expected=await rpc("ujn_editorial_bridge_secret",{});
  if(typeof expected!=="string"||expected.length!==supplied.length)return reply(403,{error:"invalid_auth"});
  let mismatch=0;for(let i=0;i<supplied.length;i++)mismatch|=supplied.charCodeAt(i)^expected.charCodeAt(i);
  if(mismatch!==0)return reply(403,{error:"invalid_auth"});
  const b=await req.json();
  if(b?.action!=="editorial_template"||!journals.has(b.journal)||!eventLabels[b.event_type]||
     typeof b.submission_id!=="string"||!/^[1-9]\d{0,8}$/.test(b.submission_id)||
     typeof b.phone!=="string"||!phone.test(b.phone)||typeof b.delivery_id!=="string"||
     !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b.delivery_id))return reply(422,{error:"invalid_message"});
  // No free-form outbound messages. Only the approved Utility template name is permitted.
  const template="ujn_editorial_update_ptbr";
  const channels=await api("/rest/v1/ujn_channels?select=id,enabled,graph_version,template_name&enabled=eq.true&limit=3");
  const c=channels.find((x:any)=>x.enabled===true&&x.template_name===template);
  if(!c)return reply(409,{error:"meta_template_not_configured"});
  const channel=await rpc("ujn_channel_config",{p_id:c.id});
  if(!channel?.enabled||!channel?.phone_number_id||!channel?.secrets?.token)return reply(503,{error:"meta_channel_unavailable"});
  const params=["Autor(a)",b.journal,b.submission_id,eventLabels[b.event_type]].map(t=>({type:"text",text:t}));
  // Modelo de acompanhamento com botão SUSPENSO por decisão editorial.
  // Manter exclusivamente o template já aprovado pela Meta.
  const chosen="ujn_editorial_update_ptbr";
  const payload={
   messaging_product:"whatsapp",to:b.phone,type:"template",
   template:{name:chosen,language:{code:"pt_BR"},components:[{type:"body",parameters:params}]}
  };
  const result=await graphRequest(channel,channel.phone_number_id+"/messages",payload,12000);
  const data=result.data;
  if(!result.ok)return reply(502,{error:"meta_rejected",code:data?.error?.code||null,subcode:data?.error?.error_subcode||null});
  const metaId=data?.messages?.[0]?.id;
  if(typeof metaId!=="string"||metaId.length<8)return reply(502,{error:"missing_meta_message_id"});
  return reply(200,{accepted:true,provider_message_id:metaId,template_name:chosen,article_url:"https://peas8810.github.io/teste_ujn/artigo/?ref="+b.journal+"-"+b.submission_id});
 }catch{return reply(503,{error:"gateway_unavailable"});}
});

