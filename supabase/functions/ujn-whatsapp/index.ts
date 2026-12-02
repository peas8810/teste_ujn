import {api,rpc,hash,boundedBytes,contact,incoming,flush,esc,id} from '../ujn-central/shared.ts';
import {resolveService} from '../ujn-central/engine.mjs';
import {menuGroups,navigationSelection,sendNavigationMessage} from '../ujn-central/whatsapp-navigation.mjs';
export async function signature(body:string,header:string|null,secret:string){if(!secret||!/^sha256=[a-f0-9]{64}$/.test(header||''))return false;const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(body)));let diff=0;for(let i=0;i<32;i++)diff|=bytes[i]^parseInt(header!.slice(7+i*2,9+i*2),16);return diff===0;}
Deno.serve(async req=>{
 const reply=(v:string,status=200)=>new Response(v,{status});const url=new URL(req.url);let cfg;
 try{cfg=await rpc('ujn_channel_config',{p_id:id(url.searchParams.get('channel'))});}catch{return reply('Channel unavailable',503);}
 if(!cfg)return reply('Channel unavailable',503);const secrets=cfg.secrets||{};
 if(req.method==='GET')return secrets.verify_token&&url.searchParams.get('hub.mode')==='subscribe'&&url.searchParams.get('hub.verify_token')===secrets.verify_token?reply(url.searchParams.get('hub.challenge')||''):reply('Invalid challenge',403);
 if(req.method!=='POST')return reply('Method not allowed',405);if(!cfg.enabled||!secrets.token||!secrets.app_secret)return reply('Channel inactive',503);
 let raw;try{raw=new TextDecoder().decode(await boundedBytes(new Response(req.body,{headers:req.headers}),200000));}catch{return reply('Payload too large',413);}
 if(!await signature(raw,req.headers.get('x-hub-signature-256'),secrets.app_secret))return reply('Unauthorized',401);
 let payload;try{payload=JSON.parse(raw);}catch{return reply('Invalid JSON',400);}if(payload.object!=='whatsapp_business_account')return reply('Ignored');
 const graph='https://graph.facebook.com/'+cfg.graph_version;
 const send=async(phone:string,text:string,event:string,navigation?:string)=>{
  const delivered=(await api('/rest/v1/academy_chat_deliveries?select=sent_at&id=eq.'+esc(event)))[0];if(delivered?.sent_at)return;
  if(!await rpc('academy_chat_delivery_claim',{p_id:event}))throw Error('BUSY');
  const deliver=(message:object)=>fetch(graph+'/'+cfg.phone_number_id+'/messages',{
   method:'POST',headers:{authorization:'Bearer '+secrets.token,'content-type':'application/json'},
   body:JSON.stringify({messaging_product:'whatsapp',to:phone,...message}),signal:AbortSignal.timeout(12000)
  });
  try{
   await sendNavigationMessage(deliver,async (response:Response)=>{
    if(!response.ok)throw Error('Delivery failed');
    await api('/rest/v1/academy_chat_deliveries?id=eq.'+esc(event),'PATCH',{sent_at:new Date().toISOString()});
   },text,navigation);
  }catch(e){await api('/rest/v1/academy_chat_deliveries?id=eq.'+esc(event),'PATCH',{lease_until:new Date(0).toISOString()});throw e;}
 };
 const fallbackMenu=[
 'Olá! Bem-vindo(a) à *Editora UJN*!',
 'Escolha uma opção:',
 '1. Revistas — artigos e acompanhamento',
 '2. Academy — certificados e pagamentos',
 '3. ArticleGenius — escrita e revisão',
 '4. Submissões pelo celular — ArticleRun',
 '5. Informações e atendimento',
 '6. Editora — Publicação de Livro',
 '7. PlagIA — análise de similaridade e relatórios',
 'Digite MENU para voltar ao início.'
 ].join('\n');
 const getMenu=async()=>{try{const rows=await api('/rest/v1/ujn_menu_settings?select=body&singleton=eq.true&limit=1');return rows[0]?.body||fallbackMenu;}catch{return fallbackMenu;}};

 try{
 for(const entry of payload.entry||[])for(const change of entry.changes||[]){const v=change.value||{};if(v.metadata?.phone_number_id!==cfg.phone_number_id)continue;
 for(const s of v.statuses||[])if(s.status==='failed')await api('/rest/v1/ujn_outbox?provider_id=eq.'+esc(s.id),'PATCH',{state:'FAILED',error:'A Meta informou falha de entrega.'});


 // Record Academy deliveries from the same signed Meta callback used by the central.
 if(Array.isArray(v.statuses)){
  const receipts=v.statuses.filter((receipt:any)=>
   receipt && ['delivered','read','failed'].includes(receipt.status) &&
   typeof receipt.id==='string' && /^wamid\.[A-Za-z0-9._=+\/-]{1,240}$/.test(receipt.id));
  for(let offset=0;offset<receipts.length;offset+=10){
   await Promise.all(receipts.slice(offset,offset+10).map((receipt:any)=>
    rpc('academy_record_whatsapp_receipt',{
     p_provider_id:receipt.id,
     p_state:receipt.status,
     p_error:receipt.status==='failed'?'Falha informada pela Meta':null
    })));
  }
 }

 // Persist real WhatsApp marketing delivery/read/failure receipts in the marketing ledger.
 if(Array.isArray(v.statuses)){
  for(const receipt of v.statuses.slice(0,25)){
   try{
    const kind=({sent:"SENT",delivered:"DELIVERED",read:"READ",failed:"FAILED"} as Record<string,string>)[receipt.status];
    if(!kind||typeof receipt.id!=="string"||!receipt.id.startsWith("wamid."))continue;
    const found=await api('/rest/v1/ujn_mkt_dispatch_queue?select=id,campaign_id,contact_id,status&provider_message_id=eq.'+esc(receipt.id)+'&limit=1');
    if(!found.length)continue;
    const job=found[0];
    const existing=await api('/rest/v1/ujn_mkt_campaign_events?select=id&campaign_id=eq.'+esc(job.campaign_id)+
      '&provider_message_id=eq.'+esc(receipt.id)+'&event_type=eq.'+kind+'&limit=1');
    if(!existing.length)await api('/rest/v1/ujn_mkt_campaign_events','POST',{
       campaign_id:job.campaign_id,contact_id:job.contact_id,
       provider_message_id:receipt.id,event_type:kind,cost_brl:0
    });
    if(kind==="FAILED"&&job.status!=="FAILED")await api('/rest/v1/ujn_mkt_dispatch_queue?id=eq.'+esc(job.id),'PATCH',{
       status:"FAILED",last_error:"META_DELIVERY_FAILED",updated_at:new Date().toISOString()
    });
   }catch(e){console.error('marketing_receipt_write_failed',String(e).slice(0,90))}
  }
 }

 // Forward signed Meta delivery/read receipts to the editorial ledger, without exposing account secrets.
 if(Array.isArray(v.statuses)&&v.statuses.length){
  try{
   const bridge=await rpc('ujn_editorial_bridge_secret',{});
   if(typeof bridge==='string'&&/^[a-f0-9]{64}$/.test(bridge)){
    await Promise.allSettled(v.statuses.slice(0,25).filter((s:any)=>['sent','delivered','read','failed'].includes(s?.status)&&typeof s.id==='string'&&s.id.startsWith('wamid.')).map(async(s:any)=>{
     await fetch('https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-editorial-wa-receipt',{
      method:'POST',headers:{'content-type':'application/json','x-ujn-editorial-bridge':bridge},
      body:JSON.stringify({action:'meta_status',provider_message_id:s.id,status:s.status}),
      redirect:'error',signal:AbortSignal.timeout(5000)
     }).catch(()=>null);
    }));
   }
  }catch{}
 }

 for(const m of v.messages||[]){if(!/^\d{8,15}$/.test(m.from)||typeof m.id!=='string'||m.id.length>140)continue;const at=Number(m.timestamp)*1000;if(!Number.isFinite(at)||Date.now()-at>23*3600000||at>Date.now()+300000)continue;
 const selection=navigationSelection(m);
 const event='ujnwa:'+await hash(cfg.id+':'+m.id);
 if(selection?.group){
  await send(m.from,menuGroups[selection.group],event,selection.group);
  continue;
 }
 const text=String(selection?.command||m.text?.body||m.button?.text||m.interactive?.button_reply?.title||'').slice(0,2500),link=text.trim().match(/^VINCULAR ([a-f0-9]{64})$/i);

 // Marketing consent is separate from editorial notifications.
 if(/^UJN MARKETING (?:SIM|PARAR)$/i.test(text.trim())){
   const optIn=/^UJN MARKETING SIM$/i.test(text.trim());
   let stored=false;
   try{
     const result=await rpc('ujn_mkt_record_meta_consent',{
       p_phone:m.from,p_message_id:m.id,p_action:optIn?'OPT_IN':'OPT_OUT',
       p_channel:'whatsapp_meta_signed'
     });
     stored=result?.ok===true;
   }catch(e){console.error('mkt_inbound_consent_failure',String(e).slice(0,90))}
   await send(m.from,stored?(optIn?
     'Sua autorização para receber informações e campanhas da Editora UJN por WhatsApp foi registrada. Este aceite é opcional e independente das notificações editoriais. Para cancelar somente o marketing, envie UJN MARKETING PARAR.':
     'Seu número foi retirado das campanhas e divulgações comerciais da Editora UJN. As notificações editoriais permanecem conforme sua autorização.'):
     'Não conseguimos registrar sua preferência agora. Tente novamente ou fale com nosso atendimento.',event);
   continue;
 }
 if(/^(?:PARAR|CANCELAR AVISOS|SAIR DAS NOTIFICAÇÕES)$/i.test(text.trim())){
   // The general PARAR command also removes the contact from marketing.
   try{await rpc('ujn_mkt_record_meta_consent',{
     p_phone:m.from,p_message_id:m.id,p_action:'OPT_OUT',p_channel:'whatsapp_meta_signed'
   });}catch(e){console.error('mkt_general_stop_failure',String(e).slice(0,90))}
   let successfullyUnsubscribed=false;
   try{
     const bridge=await rpc('ujn_editorial_bridge_secret',{});
     if(typeof bridge!=='string'||!/^[a-f0-9]{64}$/.test(bridge))throw Error('BRIDGE_UNAVAILABLE');
     const optout=await fetch('https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-editorial-wa-optout',{
       method:'POST',headers:{'content-type':'application/json','x-ujn-editorial-bridge':bridge},
       body:JSON.stringify({action:'unsubscribe_phone',phone:'+'+m.from}),redirect:'error',signal:AbortSignal.timeout(7500)
     });
     const data=await optout.json();
     successfullyUnsubscribed=optout.ok&&data.ok===true;
   }catch{}
   await send(m.from,successfullyUnsubscribed?
     'As notificações editoriais e as divulgações de marketing por WhatsApp da Editora UJN foram canceladas para seu número. Os comunicados por e-mail do OJS permanecem ativos.':
     'Não foi possível confirmar o cancelamento das notificações agora. Solicite o cancelamento à equipe editorial.',event);
   continue;
 }

 const activate=text.trim().match(/^UJN CONFIRMAR ([a-f0-9]{32})$/i);
 if(activate){
   let confirmed=false;
   try{
     const bridge=await rpc('ujn_editorial_bridge_secret',{});
     if(typeof bridge==='string'&&/^[a-f0-9]{64}$/.test(bridge)){
       const proof=await fetch('https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-editorial-phone-verify',{
         method:'POST',headers:{'content-type':'application/json','x-ujn-editorial-bridge':bridge},
         body:JSON.stringify({action:'confirm_activation_phone',code:activate[1].toLowerCase(),phone:'+'+m.from,meta_message_id:m.id}),
         redirect:'error',signal:AbortSignal.timeout(8500)
       });
       const result=await proof.json().catch(()=>({}));
       confirmed=proof.ok&&result.ok===true;
     }
   }catch{}
   await send(m.from,confirmed?
     'Seu número foi confirmado no Brain UJN. As notificações editoriais começarão somente após a conferência do vínculo com seu manuscrito no OJS.':
     'Não foi possível confirmar este código. Confira o número informado no formulário e tente novamente enquanto o código estiver válido.',event);
   continue;
 }
 if(link){const uid=await rpc('academy_chat_link_redeem',{p_hash:await hash(link[1].toLowerCase()),p_phone:m.from});if(uid)await contact(uid,m.from);await send(m.from,uid?'Conta Academy vinculada por 30 dias. Digite *2* para acessar seus pedidos ou *MENU* para ver todos os serviços.':'Código inválido ou expirado. Gere outro no Portal do Aluno: https://www.protocolo.me/academy/portal/#academy-chat',event);continue;}
 const bound=(await api('/rest/v1/academy_chat_links?select=user_id&phone=eq.'+m.from+'&expires_at=gt.'+esc(new Date().toISOString())))[0];
 if(/^desconectar$/i.test(text.trim())){if(bound)await api('/rest/v1/academy_chat_links?user_id=eq.'+bound.user_id,'DELETE');await send(m.from,'Conta desconectada. Seus pedidos continuam no site.',event);continue;}
 if(bound){const a=await api('/auth/v1/admin/users/'+bound.user_id);if(!a?.id||a.deleted_at||(a.banned_until&&Date.parse(a.banned_until)>Date.now()))throw Error('Invalid account');}
 const cid=await contact(bound?.user_id||null,m.from),c=(await api('/rest/v1/ujn_contacts?select=current_service&id=eq.'+cid))[0];let service=c.current_service;
 if(selection?.editorial&&service!=='revistas'){
  await send(m.from,'Para usar esta opção, escolha primeiro *1. Revistas*.\n\n'+await getMenu(),event,'home');
  continue;
 }
 const t=/^(?:voltar ao in[ií]cio|menu principal)$/i.test(text.trim())?'MENU':text.trim();
 // WhatsApp Inteligente 2.0: 10% shadow pilot on real conversations.
 // NO WhatsApp transmission, no state changes, and no bridge between personal datasets.
 // Operational commands and the existing bot remain authoritative.
 if((service==="revistas"||service==="suporte")&&t.length>=2&&
    !/^(?:VINCULAR|UJN CONFIRMAR|UJN MARKETING|PARAR|CANCELAR AVISOS|SAIR DAS NOTIFICAÇÕES)/i.test(t)&&
    /^[a-f0-9]{64}$/.test(event.slice(6))&&parseInt(event.slice(-2),16)<26){
  const observe=(async()=>{
   try{
    const bridge=await rpc('ujn_editorial_bridge_secret',{});
    if(typeof bridge!=="string"||!/^[a-f0-9]{64}$/.test(bridge))return;
    const result=await fetch('https://jufnkfyvqgkrxsbctqqk.supabase.co/functions/v1/ujn-wa-intelligence-shadow-v2',{
     method:'POST',headers:{'content-type':'application/json','x-ujn-editorial-bridge':bridge},
     body:JSON.stringify({action:'shadow',event_key:event,text:t,service}),
     redirect:'error',signal:AbortSignal.timeout(18000)
    });
    if(!result.ok)console.error("wa_v2_shadow_http",result.status);
   }catch(e){console.error("wa_v2_shadow_failed",String(e).slice(0,80))}
  })();
  try{EdgeRuntime.waitUntil(observe)}catch{/* no effect on actual bot */}
 }

 // Brain UJN: a caixa original é a fonte única para mensagens e disparos.
 // Preservar todo comando operacional acima; não tocar nas conversas HUMAN.
 // Fluxo original restaurado: escolhas 1–4 e navegação pertencem aos serviços tradicionais.
 // A IA de consulta contextual atende SOMENTE o serviço 5 após o menu.
 const menuChoice=/^[1-7]$/.test(t);
 const navigation=/^(?:menu|inicio|início|trocar serviço|trocar servico|voltar ao menu|voltar|oi|ola|olá|bom dia|boa tarde|boa noite|teste|revistas|academy|articlegenius|article genius|submissão de artigos|informações e atendimento|editora|plagia)$/i.test(t);
 const articleCommand=/^(?:MEUS ARTIGOS|(?:MEU ARTIGO|MAIS ARTIGOS) (?:REMUNOM|RSV|RJNM|JIRRS|NEXUS) #[1-9]\d{0,8})$/i.test(t);
 const editorialRoute=articleCommand || (service==="suporte" && !menuChoice && !navigation);
 if(editorialRoute){
   // Respeitar qualquer atendimento humano já assumido pelo operador.
   const activeHuman=await api('/rest/v1/ujn_conversations?select=id&contact_id=eq.'+cid+'&state=eq.HUMAN&limit=1');
   if(activeHuman.length){
     const humanService=(await api('/rest/v1/ujn_conversations?select=service_id&id=eq.'+activeHuman[0].id+'&limit=1'))[0]?.service_id||"suporte";
     const keep=await rpc('ujn_ingest',{p_contact:cid,p_service:humanService,p_event:event,p_text:t,p_channel:cfg.id});
     continue;
   }
   const canonicalService="suporte";
   try{
     const result=await rpc('ujn_ingest',{p_contact:cid,p_service:"suporte",p_event:event,p_text:t,p_channel:cfg.id});
     const thread=result.conversation;
     await api('/rest/v1/ujn_contacts?id=eq.'+cid,'PATCH',{current_service:canonicalService});
     if(result.duplicate)continue;
     if(thread.state!=="BOT")continue;
     let answer="",handoff=false,source="ujn_ai_agent",audit:any={intent:"unknown",confidence:"low",decision:"unavailable",verification:"not_verified",tools_used:[],checked_at:null};
     const nextState={...thread.bot_state};
     const rating=nextState.feedback;
     const feedbackChoice=/^sim$/i.test(t)?'resolved':/^ainda tenho d[úu]vida$/i.test(t)?'needs_detail':null;
     const validFeedback=feedbackChoice && rating && (!selection?.feedbackEvent || selection.feedbackEvent===rating.event);
     let controls:any='supportAnswer';
     let choices=['5 — Outra dúvida','Falar com a equipe','MENU'];
     const named=t.toUpperCase().match(/\b(REMUNOM|RJNM|RSV|JIRRS|NEXUS)\b/)?.[1];
     if(named)nextState.supportJournal=named;
     const continuation=named && t.trim().toUpperCase()===named && nextState.pendingPolicy;
     const clarified=!!nextState.pendingDetail;
     const question=continuation?String(nextState.pendingPolicy).slice(0,1450):clarified?String(nextState.pendingDetail).slice(0,650)+" — "+t.slice(0,820):t.slice(0,1500);
     delete nextState.pendingDetail;
     delete nextState.pendingPolicy;
     const humanRequested=/^falar com (?:a equipe|uma pessoa)$/i.test(t);
     if(validFeedback){
       delete nextState.feedback;
       source="support_feedback";
       audit={intent:rating.intent,decision:"support_feedback",outcome:feedbackChoice,answer_event:rating.event};
       if(feedbackChoice==='resolved'){
         answer="Obrigado por confirmar. Se surgir outra dúvida, pode escrever por aqui.";
       }else{
         nextState.pendingDetail=rating.question;
         answer="Qual ponto da resposta ainda ficou em aberto? Pode enviar só esse detalhe para retomarmos a pergunta.";
         controls='returnHome';choices=['Falar com a equipe','MENU'];
       }
     }else if(selection?.feedbackEvent){
       answer="Essa avaliação é de uma resposta anterior. Você pode enviar sua dúvida por aqui.";
       audit.decision="outdated_feedback";
     }else if(articleCommand){
       delete nextState.feedback;
       const bridge=await rpc('ujn_editorial_bridge_secret',{});
       const r=await fetch('https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-wa-ai-agent-v1',{method:'POST',headers:{'content-type':'application/json','x-ujn-editorial-bridge':bridge},body:JSON.stringify({action:'my_articles',phone:'+'+m.from,body:t.toUpperCase()}),signal:AbortSignal.timeout(18000),redirect:'error'}).catch(()=>null);
       const data=r?.ok?await r.json().catch(()=>null):null;
       answer=data?.ok?data.answer:'Não consegui consultar seus artigos agora. Digite MEUS ARTIGOS para tentar novamente.';
       controls=data?.navigation||'myArticlesEnd';choices=['MEUS ARTIGOS','MENU'];
       audit.intent="my_articles";audit.decision=data?.ok?"verified_article_lookup":"article_lookup_unavailable";
     }else if(humanRequested){
       answer="Sua conversa entrou na fila da equipe. Você pode continuar enviando informações por aqui.";
       handoff=true;
       source="human_requested";
       audit.intent="human_support";
       audit.decision="explicit_human_handoff";
     }else try{
       const bridge=await rpc('ujn_editorial_bridge_secret',{});
       if(typeof bridge!=="string"||!/^[a-f0-9]{64}$/.test(bridge))throw Error("EDITORIAL_BRIDGE_MISSING");
       const now=esc(new Date().toISOString());
       const terms=[...new Set(question.toLowerCase().match(/[a-zà-ú]{4,}/g)||[])].filter(w=>!["como","para","qual","quais","sobre","revista"].includes(w));
       const rows=terms.length?await api('/rest/v1/ujn_ai_knowledge?select=question,canonical_answer&quality=eq.APPROVED&and=(or(valid_from.is.null,valid_from.lte.'+now+'),or(valid_until.is.null,valid_until.gt.'+now+'))&or=('+terms.slice(0,4).map(w=>'question.ilike.*'+esc(w)+'*').join(',')+')&limit=4').catch(()=>[]):[];
       const approved=rows.map((x:any)=>({question:String(x.question).slice(0,350),answer:String(x.canonical_answer).slice(0,1100)}));
       const response=await fetch('https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-wa-ai-agent-v1',{
         method:'POST',headers:{'content-type':'application/json','x-ujn-editorial-bridge':bridge},
         body:JSON.stringify({action:'dry_run',phone:'+'+m.from,body:question,journal_hint:nextState.supportJournal,clarified,approved}),
         redirect:'error',signal:AbortSignal.timeout(26000)
       });
       const data=await response.json().catch(()=>({}));
       if(!response.ok||data.ok!==true||typeof data.answer!=="string"||!data.answer.trim())throw Error("EDITORIAL_AI_NOT_READY");
       if(data.evidence?.decision==="ask_support_detail")nextState.pendingDetail=question;
       if(data.evidence?.decision==="ask_policy_journal")nextState.pendingPolicy=question;
       answer=data.answer.trim().slice(0,2800);
       handoff=data.escalate===true;
       source=String(data.evidence?.source||"ujn_ai_agent").slice(0,70);
       audit={intent:String(data.intent||"unknown").slice(0,60),confidence:String(data.confidence||"low").slice(0,20),
         decision:String(data.evidence?.decision||"not_recorded").slice(0,100),
         verification:String(data.evidence?.verification||"not_verified").slice(0,30),
         tools_used:Array.isArray(data.evidence?.tools_used)?data.evidence.tools_used.slice(0,12).map((x:any)=>String(x).slice(0,45)):[],
         checked_at:data.evidence?.checked_at||null,
         journal_code:data.journal_code||null,submission_id:data.submission_id||null,
         escalated:data.escalate===true};

       // Links de pagamento não são permitidos, nem por falha do modelo.
       if(/(?:https?:\/\/|www\.)[^\s]*(?:pagamento|checkout|mercadopago|mpago|pix|boleto)/i.test(answer)){
         answer="Para sua segurança, não enviamos links de pagamento neste atendimento. Informe a revista e o número do artigo para orientação da equipe.";handoff=true;audit.decision="blocked_payment_url";
       }
     }catch(e){
       console.error("editorial_ai_generation_error",String(e).slice(0,100));
       answer="Recebemos sua mensagem. Nossa equipe editorial verificará a solicitação e retornará pelo atendimento.";handoff=true;source="ai_unavailable";
     }
     // Somente links institucionais autorizados: nunca direcionar a pagamentos.
     const safeHosts=new Set(["articlerun.org","www.articlerun.org","remunom.ojsbr.com","rsv.ojsbr.com","jrnm.ojsbr.com","rjnm.ojsbr.com","jirrs.org.uk","nexussr.org.uk","publisherujn.com","www.publisherujn.com","doi.org","www.doi.org"]);
     let suspicious=false;
     for(const u of answer.match(/https?:\/\/[^\s)<>]+/gi)||[]){
       try{if(!safeHosts.has(new URL(u).hostname.toLowerCase()))suspicious=true}
       catch{suspicious=true}
     }
     if(suspicious){controls="returnHome";answer="Recebi sua mensagem. Para evitar links não verificados, encaminhei a solicitação à equipe editorial.";handoff=true;source="unverified_url_blocked";audit.decision="blocked_unapproved_url";}
     if(!validFeedback && !selection?.feedbackEvent && !articleCommand){
       delete nextState.feedback;
       if(!handoff && !nextState.pendingDetail && !nextState.pendingPolicy && !['identity_verification_required','request_article_identification','access_support_requires_diagnosis'].includes(audit.decision)){
         nextState.feedback={event,intent:audit.intent,question};
         answer+='\n\nResolveu sua dúvida?';
         controls={kind:'feedback',event};choices=['Sim','Ainda tenho dúvida','MENU'];
       }
     }
     const saved=await rpc('ujn_bot_reply',{
       p_id:thread.id,p_event:event,p_revision:thread.revision,p_text:answer,
       p_payload:{text:answer,choices:handoff?[]:choices,links:[],
        whatsapp_navigation:handoff?undefined:controls,source:"brain_ujn_editorial_ai",evidence:source,audit:{...audit,escalated:handoff}},
       p_state:nextState,p_handoff:handoff
     });
     if(handoff){
       await api('/rest/v1/ujn_ai_draft_queue','POST',{
         channel:"whatsapp",source_system:"ujn_whatsapp",
         source_external_id:event,intent:"editorial_handoff",
         suggested_reply:answer,knowledge_ids:[],state:"NEEDS_REVIEW"
       }).catch(e=>console.error("ai_draft_queue_error",String(e).slice(0,75)));
     }
     if(!saved.paused)await flush(thread.id);
   }catch(e){
     console.error("canonical_editorial_ingest_failed",String(e).slice(0,100));
     // Sem segundo canal de envio: evita respostas duplicadas fora da caixa principal.
     throw e;
   }
   continue;
 }

 if(/^(?:menu|inicio|início|trocar serviço|trocar servico|voltar ao menu|voltar|oi|ola|olá|bom dia|boa tarde|boa noite|teste)$/i.test(t)){
   await api('/rest/v1/ujn_contacts?id=eq.'+cid,'PATCH',{current_service:null});
   await send(m.from,await getMenu(),event,'home');continue;
 }
 // Numeric sector navigation stays active even when a previous sector was selected.
 // Preserve numeric answers while a guided intake form is in progress.
 const numericChoice=!selection?.sector&&/^[1-7]$/.test(t);
 let inForm=false;
 if(service&&numericChoice){
   const active=await api('/rest/v1/ujn_conversations?select=bot_state,state&contact_id=eq.'+cid+'&service_id=eq.'+esc(service)+'&state=neq.CLOSED&order=created_at.desc&limit=1');
   const step=active[0]?.bot_state?.step;
   inForm=active[0]?.state==='BOT'&&(Number.isInteger(step)||step==='confirm');
 }
 // Academy has its own numeric choice lists (for example, selecting a request).
 // Do not confuse those selections with global service navigation.
 if(numericChoice&&service==='academy'&&bound?.user_id){
   const sessions=await api('/rest/v1/academy_chat_sessions?select=state&user_id=eq.'+bound.user_id+'&limit=1');
   const a=sessions[0]?.state||{};
   if(a.step!==null&&a.step!==undefined)inForm=true;
   if(Array.isArray(a.list)&&a.list.length>0)inForm=true;
 }
 const previousService=service;
 const selected=!inForm?resolveService(t):null;
 if(selected){
   service=selected;
   await api('/rest/v1/ujn_contacts?id=eq.'+cid,'PATCH',{current_service:service});
 }
 if(!service){await send(m.from,await getMenu(),event,'home');continue;}
 let file;const media=m.document||m.image;if(media?.id){if(!/^\d+$/.test(media.id))throw Error('Invalid media');file={name:media.filename||'foto.jpg',bytes:async()=>{const r=await fetch(graph+'/'+media.id,{headers:{authorization:'Bearer '+secrets.token},signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Reenvie o arquivo.');const d=await r.json(),location=new URL(d.url);if(location.protocol!=='https:'||!(location.hostname.endsWith('.fbsbx.com')||location.hostname==='lookaside.facebook.com')||Number(d.file_size)>10485760)throw Error('Arquivo inválido ou maior que 10 MB.');return boundedBytes(await fetch(location,{headers:{authorization:'Bearer '+secrets.token},redirect:'error',signal:AbortSignal.timeout(20000)}));}};}
 if(!file&&!text){await send(m.from,'Envie texto, PDF, DOCX, JPG ou PNG de até 10 MB. Áudios ainda não são transcritos.',event);continue;}
 const directText=selected==='revistas'?'REVISTAS':selected==='academy'?'Iniciar':selected==='editora'||selected==='plagia'?text:selected?'Informações':text;
 let supportEntry;
 if(selected==="suporte"){
   const rows=previousService==="revistas"?await api('/rest/v1/ujn_conversations?select=bot_state&contact_id=eq.'+cid+'&service_id=eq.revistas&order=created_at.desc&limit=1').catch(()=>[]):[];
   supportEntry={journal:rows[0]?.bot_state?.journal||null,reset:previousService!=="suporte"};
 }
 const result=await incoming(cid,service,event,directText,bound?.user_id||null,cfg.id,file,supportEntry);await flush(result.conversation);
 }
 }
 return reply('OK');
 }catch{return reply('Retry later',503);}
});
