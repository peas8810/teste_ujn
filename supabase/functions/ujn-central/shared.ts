import {api,rpc,BASE,SR,processTurn,hash,boundedBytes} from '../academy-chat/backend.ts';
import {serviceTurn,SERVICES} from './engine.mjs';
export {api,rpc,BASE,SR,hash,boundedBytes};
export const id=(v:any)=>{if(typeof v!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v))throw Error('Identificador inválido');return v;};
export const esc=(v:any)=>encodeURIComponent(String(v));
export async function agent(user:string,service?:string){return rpc(service?'ujn_access':'ujn_super',service?{p_user:user,p_service:service}:{p_user:user});}
export async function contact(user:string|null,phone:string|null=null){return rpc('ujn_contact',{p_user:user,p_phone:phone});}
export async function conversation(cid:string){const r=(await api('/rest/v1/ujn_conversations?select=*&id=eq.'+id(cid)))[0];if(!r)throw Error('Atendimento não encontrado');return r;}
export async function saveFile(c:any,file:any,event:string){
 const bytes=await file.bytes();if(!bytes.length||bytes.length>10485760)throw Error('Envie um arquivo de até 10 MB.');let mime,ext;
 if(bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&bytes[3]===70){mime='application/pdf';ext='pdf';}
 else if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255){mime='image/jpeg';ext='jpg';}
 else if([137,80,78,71,13,10,26,10].every((x,i)=>bytes[i]===x)){mime='image/png';ext='png';}
 else if(/\.docx$/i.test(file.name)&&bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4&&new TextDecoder().decode(bytes).includes('word/document.xml')){mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';ext='docx';}
 else throw Error('Envie PDF, DOCX, JPG ou PNG.');
 const digest=await hash(event),aid=digest.slice(0,8)+'-'+digest.slice(8,12)+'-4'+digest.slice(13,16)+'-8'+digest.slice(17,20)+'-'+digest.slice(20,32),path=c.contact_id+'/'+c.id+'/'+aid+'.'+ext;
 const existing=await api('/rest/v1/ujn_attachments?select=id&id=eq.'+aid);if(existing.length)return aid;
 const r=await fetch(BASE+'/storage/v1/object/ujn-atendimento/'+path,{method:'POST',headers:{apikey:SR,authorization:'Bearer '+SR,'content-type':mime,'x-upsert':'false'},body:bytes,signal:AbortSignal.timeout(20000)});if(!r.ok){const error=await r.json().catch(()=>({}));if(r.status!==409&&String(error.statusCode)!=='409')throw Error('Falha no recebimento do arquivo.');}
 await api('/rest/v1/ujn_attachments','POST',{id:aid,conversation_id:c.id,contact_id:c.contact_id,file_path:path,file_name:String(file.name||'documento.'+ext).slice(0,240),mime});return aid;
}


const PUBLIC_JOURNALS:Record<string,string>={REMUNOM:"https://remunom.ojsbr.com/multidisciplinar",JIRRS:"https://jirrs.org.uk/jirrs",NEXUS:"https://nexussr.org.uk/nexussr",RSV:"https://rsv.ojsbr.com/rsv",RJNM:"https://jrnm.ojsbr.com/juridica"};
const PUBLIC_DECLARATIONS:Record<string,string>={
 REMUNOM:"https://remunom.ojsbr.com/multidisciplinar/declaracoes/consulta",
 JIRRS:"https://jirrs.org.uk/jirrs/declaracoes/consulta",
 NEXUS:"https://nexussr.org.uk/nexussr/declaracoes/consulta",
 RSV:"https://rsv.ojsbr.com/rsv/declaracoes/consulta",
 RJNM:"https://jrnm.ojsbr.com/juridica/declaracoes/consulta"
};
const decodePublic=(s:string)=>s.replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Math.min(Number(n),0x10ffff)));
const plain=(s:string)=>decodePublic(s.replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim()).replace(/\s+/g," ").trim();
const fold=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();
const PUBLIC_SEARCH_LIMIT=8;
async function publishedFromAPI(code:string,term:string){
 try{
  const bridge=await rpc("ujn_editorial_bridge_secret",{});
  if(typeof bridge!=="string"||!/^[a-f0-9]{64}$/.test(bridge))return null;
  const r=await fetch("https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-ojs-public-lookup",{
   method:"POST",redirect:"error",headers:{"x-ujn-editorial-bridge":bridge,"content-type":"application/json"},
   body:JSON.stringify({action:"public_search",journal:code,query:term}),signal:AbortSignal.timeout(4000)
  });
  if(!r.ok)return null;
  const d=await r.json().catch(()=>null);
  if(d?.scope!=="published_only"||!Array.isArray(d.items)||d.lookup_completed!==true)return null;
  const root=PUBLIC_JOURNALS[code],items=[];
  for(const article of d.items.slice(0,PUBLIC_SEARCH_LIMIT)){
   const id=String(article.id||"");
   if(!/^[1-9]\d{0,8}$/.test(id)||typeof article.title!=="string"||typeof article.url!=="string")continue;
   const url=new URL(article.url);
   if(url.protocol!=="https:"||url.hostname!==new URL(root).hostname||!/\/article\/view\/[1-9]\d{0,8}(?:\/\d+)?$/.test(url.pathname))continue;
   const rawDoi=typeof article.doi==="string"?article.doi.trim():"";
   const doi=rawDoi.match(/(?:https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/[^\s<>"']+)/i)?.[1];
   items.push({id,title:plain(article.title).slice(0,180),url:url.origin+url.pathname,status:"PUBLICADO",...(doi?{doi:doi.slice(0,160)}:{})});
  }
  return {items,source:"ojs_api_public",morePossible:!!d.more_possible,lookupCompleted:true};
 }catch{return null;}
}
async function publicDeclarationsSearch(code:string,term:string){
 const id=/^[1-9]\d{0,8}$/.test(term);
 const root=PUBLIC_JOURNALS[code],endpoint=PUBLIC_DECLARATIONS[code];
 // The official declaration search supports DOI/title/author, but not OJS submission IDs.
 // ID lookups use the published article page; name searches use the official author's field.
 const url=id?root+"/article/view/"+term:endpoint+"?"+new URLSearchParams({query:term,tipo:"autor"}).toString();
 const r=await fetch(url,{method:"GET",headers:{"accept":"text/html"},redirect:"error",signal:AbortSignal.timeout(14000)}).catch(()=>null);
 if(!r?.ok||!(r.headers.get("content-type")||"").includes("text/html"))return {items:[],error:"A consulta oficial está temporariamente indisponível",consultUrl:endpoint};
 if(Number(r.headers.get("content-length")||0)>1900000)return {items:[],error:"A consulta retornou um resultado grande demais",consultUrl:url};
 const html=await r.text();if(html.length>1900000)return {items:[],error:"A consulta retornou um resultado grande demais",consultUrl:url};
 if(id){
  // Never infer publication merely from an article ID appearing in navigation or a 404 page.
  const match=html.match(/<h1[^>]*class="[^"]*page_title[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
  const title=plain(match?.[1]||"");
  if(!title||!html.includes('obj_article_details'))return {items:[],source:"article_public_page",consultUrl:endpoint};
  return {items:[{id:term,title:title.slice(0,180),url,status:"PUBLICADO"}],source:"article_public_page"};
 }
 if(!html.includes('id="resultado"'))return {items:[],error:"A página oficial não devolveu uma tabela de resultados",consultUrl:url};
 const found:{id:string,title:string,url:string,status:string,doi?:string}[]=[];
 // The OJSBR declarations form displays each article in a 4-row block. Extract only
 // a confirmed publicly published entry and its public article link, never private review data.
 const heads=[...html.matchAll(/<tr class="bg-white">\s*<td[^>]*rowspan="\d+"[^>]*>\s*([1-9]\d{0,8})\s*<\/td>/g)];
 for(let i=0;i<heads.length;i++){
  if(found.length>=PUBLIC_SEARCH_LIMIT)break;
  const id=heads[i][1];
  const section=html.slice(heads[i].index,heads[i+1]?.index??html.indexOf("</tbody>",heads[i].index));
  const author=plain((section.match(/<b>\s*(?:Authorship|Autoria|Autores?)\s*:\s*<\/b>([\s\S]*?)<\/td>/i)||[])[1]||"");
  if(!fold(author).includes(fold(term)))continue;
  const title=plain((section.match(/<div class="titulo-artigo">([\s\S]*?)<\/div>/i)||[])[1]||"");
  if(!title)continue;
  const links=[...section.matchAll(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
  const article=links.find(a=>/\/article\/view\/[1-9]\d{0,8}(?:\/\d+)?(?:[?#]|$)/.test(a[1])&&/\b(?:Published|Publicado|Publicad[oa])\b/i.test(plain(a[2])));
  if(!article)continue;
  let parsed:URL;
  try{parsed=new URL(decodePublic(article[1]));}catch{continue}
  if(parsed.protocol!=="https:"||parsed.hostname!==new URL(root).hostname||!parsed.pathname.includes("/article/view/"+id))continue;
  const doi=plain((section.match(/<b>DOI:\s*<\/b>\s*<a[^>]*>([\s\S]*?)<\/a>/i)||[])[1]||"");
  found.push({id,title:title.slice(0,180),url:parsed.origin+parsed.pathname,status:"PUBLICADO",...(doi?{doi:doi.slice(0,120)}:{})});
 }
 return {items:found,source:"ojsbr_declarations",consultUrl:url,morePossible:heads.length>PUBLIC_SEARCH_LIMIT};
}
export async function publicOjsSearch(code:string,term:string){
 if(!Object.prototype.hasOwnProperty.call(PUBLIC_JOURNALS,code)||typeof term!=="string"||term.length>100||term.trim().length<2)return {items:[],error:"Busca inválida"};
 const q=term.trim();
 const viaApi=await publishedFromAPI(code,q);
 if(/^[1-9]\d{0,8}$/.test(q)&&viaApi)return viaApi;
 const viaPage=await publicDeclarationsSearch(code,q);
 if(viaPage.items?.length)return viaPage;
 if(viaApi)return viaApi;
 return viaPage;
}

export async function officialMirrorSearch(code:string,raw:string){
 if(!["REMUNOM","RSV","RJNM","JIRRS","NEXUS"].includes(code))return {items:[],error:"Revista inválida"};
 const match=raw.trim().match(/^(doi|titulo|título|autor)\s*:\s*(.+)$/i);
 const term=(match?match[2]:raw).trim();
 const type=match?({"doi":"doi","titulo":"title","título":"title","autor":"author"} as Record<string,string>)[fold(match[1])]:/^(?:https?:\/\/(?:dx\.)?doi\.org\/)?10\.\d{4,9}\//i.test(term)?"doi":"auto";
 if(term.length<3||term.length>120)return {items:[],error:"Busca inválida"};
 const cleanTerm=type==="doi"?term.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,""):term;
 let publicItems:any[]=[];
 let publicError=false;
 try{
  const kinds=type==="auto"?["title","author"]:[type];
  const results=await Promise.all(kinds.map(async kind=>{
   try{
    const r=await fetch("https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-ojsbr-mirror",{
     method:"POST",headers:{"content-type":"application/json"},
     body:JSON.stringify({journal:code,query:cleanTerm,type:kind}),signal:AbortSignal.timeout(10500),redirect:"error"
    });
    if(!r.ok)return null;
    const d=await r.json();
    return d?.scope==="official_visible_records"&&Array.isArray(d.items)?d.items:null;
   }catch{return null;}
  }));
  publicError=results.every(x=>x===null);
  const seen=new Set();
  publicItems=results.flatMap(x=>x||[]).filter(x=>{
   const id=String(x.id||"");
   if(!/^[1-9]\d{0,8}$/.test(id)||seen.has(id)||typeof x.title!=="string"||!x.title)return false;
   seen.add(id);return true;
  }).slice(0,8).map(x=>({
   id:String(x.id),title:plain(x.title).slice(0,200),authors:plain(String(x.authors||"")).replace(/\s*\(\s*\)/g,"").trim().slice(0,400),
   doi:typeof x.doi==="string"?x.doi:null,links:Array.isArray(x.links)?x.links.slice(0,4):[],
   status:String(x.status||"NÃO PUBLICADO").slice(0,40)
  }));
 }catch{publicError=true}
 // Keep published records as they are. Only use the privileged OJS connector
 // to obtain a deliberately reduced public summary for not-yet-published records.
 // Always query the editorial connector too: the same author may have published and in-review articles.
 let editorialItems:any[]=[];
 let editorialError=false;
 try{
  const bridge=await rpc("ujn_editorial_bridge_secret",{});
  if(typeof bridge!=="string"||!/^[a-f0-9]{64}$/.test(bridge))throw Error("BRIDGE_UNAVAILABLE");
  const response=await fetch("https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-ojsbr-editor-search",{
   method:"POST",headers:{"content-type":"application/json","x-ujn-editorial-bridge":bridge},
   body:JSON.stringify({action:"editorial_lookup",journal:code,query:cleanTerm}),
   redirect:"error",signal:AbortSignal.timeout(12500)
  });
  if(!response.ok)throw Error("OJS_EDITORIAL_UNAVAILABLE");
  const data=await response.json();
  if(data?.scope!=="editorial"||!Array.isArray(data.items)||data.error)throw Error("OJS_EDITORIAL_INVALID");
  const key=fold(cleanTerm);
  editorialItems=data.items.filter((a:any)=>{
   if(!/^[1-9]\d{0,8}$/.test(String(a.id||"")))return false;
   if(typeof a.title!=="string"||!a.title.trim())return false;
   // Never make rejection decisions, reviewer reports, internal links or author contact data public.
   if(type==="doi")return typeof a.doi==="string"&&fold(a.doi)===key;
   if(type==="title")return fold(String(a.title)).includes(key);
   if(type==="auto")return fold(String(a.title)).includes(key)||fold(String(a.authors||"")).includes(key);
   return fold(String(a.authors||"")).includes(key);
  }).filter((a:any)=>a.status!=="REJEITADO").slice(0,8)
   .map((a:any)=>({
    id:String(a.id),title:plain(a.title).slice(0,200),
    authors:plain(String(a.authors||"")).replace(/\s*\(\s*\)/g,"").trim().slice(0,400),
    status:a.status==="PUBLICADO"?"PUBLICADO":a.stage==="Editoração"?"EM EDITORAÇÃO":a.stage==="Produção"?"EM PRODUÇÃO":"EM ANÁLISE",
    doi:typeof a.doi==="string"&&/^10\.\d{4,9}\/\S{1,150}$/i.test(a.doi)?a.doi:null,
    submitted_at:typeof a.date_submitted==="string"?a.date_submitted.slice(0,10):null,
    source:"ojs_editorial_summary",
    links:a.status==="PUBLICADO"&&typeof a.public_url==="string"?[{label:"Publicação",url:a.public_url}]:[]
   }));
 }catch{editorialError=true}
 if(editorialItems.length){
  const seen=new Set(publicItems.map((a:any)=>a.id));
  return {items:[...publicItems,...editorialItems.filter((x:any)=>!seen.has(x.id))].slice(0,8),source:"ojs_official_plus_editorial"};
 }
 if(publicItems.length)return {items:publicItems,source:"official_public"};
 if(editorialError&&publicError)return {items:[],error:"Ambas as consultas OJS estão indisponíveis"};
 if(editorialError)return {items:[],error:"A pesquisa editorial não foi confirmada; a consulta pública não retornou artigos"};
 return {items:[],source:"ojs_queried_no_match"};
}
export async function editorOjsSearch(uid:string,code:string,query:string){
 if(!["REMUNOM","RSV","RJNM","JIRRS","NEXUS"].includes(code)||!uid||query.length>120)return null;
 // UJN administrative privilege must be checked on the server, not from a WhatsApp text.
 if(await agent(uid)!==true)return null;
 try{
 const bridge=await rpc("ujn_editorial_bridge_secret",{});
 if(typeof bridge!=="string"||!/^[a-f0-9]{64}$/.test(bridge))return {error:"ADMIN_BRIDGE_UNAVAILABLE"};
 const r=await fetch("https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-ojsbr-editor-search",{
  method:"POST",headers:{"content-type":"application/json","x-ujn-editorial-bridge":bridge},
  body:JSON.stringify({action:"editorial_lookup",journal:code,query:query.trim()}),redirect:"error",signal:AbortSignal.timeout(12500)
 });
 if(!r.ok)return {error:"EDITORIAL_LOOKUP_UNAVAILABLE"};
 const body=await r.json();
 if(body?.scope!=="editorial"||!Array.isArray(body.items))return {error:"EDITORIAL_LOOKUP_UNAVAILABLE"};
 return body;
 }catch{return {error:"EDITORIAL_LOOKUP_UNAVAILABLE"}}
}
export async function verifiedEditorialStatus(userId:string,code:string,submissionId:string){
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)||!Object.hasOwn(PUBLIC_JOURNALS,code)||!(/^[1-9][0-9]{0,8}$/).test(submissionId))return null;
 try{
 const bridge=await rpc("ujn_editorial_bridge_secret",{});
 if(typeof bridge!=="string"||!/^[a-f0-9]{64}$/.test(bridge))return null;
 const r=await fetch("https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-ojs-verified-status",{method:"POST",redirect:"error",headers:{"content-type":"application/json","x-ujn-editorial-bridge":bridge},body:JSON.stringify({action:"verified_status",user_id:userId,journal:code,submission_id:submissionId}),signal:AbortSignal.timeout(7000)});
 if(!r.ok)return null;
 const result=await r.json();
 return result?.verified===true?result:null;
 }catch{return null;}
}

// Additive, gated contextual fallback. The existing guided flow remains authoritative.
async function contextualFallback(message:string,service:string,event:string){
 if(typeof message!=="string"||message.trim().length<3||message.length>900||!/^(revistas|suporte)$/.test(service))return null;
 const settings=(await api('/rest/v1/ujn_whatsapp_intelligence_v2_config?select=automatic_reply_enabled,sample_percent&id=eq.true&limit=1')).at(0);
 if(!settings?.automatic_reply_enabled)return null;
 const sample=Number(settings.sample_percent)||0;
 if(!/^ujnwa:[a-f0-9]{64}$/.test(event)||parseInt(event.slice(-2),16)>=Math.floor(sample*2.56))return null;
 const secret=await rpc('ujn_editorial_bridge_secret',{});
 if(typeof secret!=="string"||!/^[a-f0-9]{64}$/.test(secret))return null;
 const r=await fetch(BASE+"/functions/v1/ujn-wa-intelligence-shadow-v2",{
  method:"POST",headers:{"content-type":"application/json","x-ujn-editorial-bridge":secret},
  body:JSON.stringify({action:"dry_run",text:message,service}),redirect:"error",signal:AbortSignal.timeout(11000)
 });
 if(!r.ok)return null;
 const v=await r.json();
 if(v?.ok!==true||v?.shadow!==true||v?.sent!==false)return null;
 // Never auto-answer private article status, financial matters or editorial changes from this layer.
 if(!["general","submission","certificates","editorial_status","access_support"].includes(v.intent)||!["DRAFT","ASK"].includes(v.recommendation))return null;
 if(!Number.isFinite(v.confidence)||v.confidence<0.79||typeof v.answer!=="string"||v.answer.length<20||v.answer.length>850)return null;
 if(/(?:pix|boleto|taxa|custeio|pagamento|pague|foi aceito|foi publicado|doi:\s*10\.|https?:\/\/[^\s]+(?:checkout|pagamento))/i.test(v.answer))return null;
 return {text:v.answer,source:"wa_intelligent_v2_low_risk",intent:v.intent,confidence:v.confidence};
}

async function approvedEditorialAnswer(question:string){
 const text=question.trim();
 if(text.length<5||text.length>200||/[%,_*()\r\n]/.test(text))return null;
 try{
  const rows=await api('/rest/v1/ujn_ai_knowledge?select=canonical_answer&area=in.(revistas,submissoes)&quality=eq.APPROVED'+
   '&approved_at=not.is.null&valid_from=lte.'+esc(new Date().toISOString())+
   '&or=(valid_until.is.null,valid_until.gt.'+esc(new Date().toISOString())+')&question=ilike.'+esc(text)+'&limit=2');
  const answer=rows.length===1?rows[0].canonical_answer:null;
  if(typeof answer!=='string'||!answer.trim()||answer.length>1400||
    /(?:https?:|www\.|@|pix|boleto|checkout|comprovante|\b\d{3,}\b)/i.test(answer))return null;
  return answer;
 }catch{return null;}
}

async function whatsappEditorialStatus(phone:string,journal?:string,submissionId?:string){
 const unavailable={kind:'unavailable'};
 try{
  const bridge=await rpc('ujn_editorial_bridge_secret',{});
  if(typeof bridge!=='string'||!/^[a-f0-9]{64}$/.test(bridge))return unavailable;
  const response=await fetch('https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-editorial-wa-status',{
   method:'POST',headers:{'content-type':'application/json','x-ujn-editorial-bridge':bridge},
   body:JSON.stringify({phone,journal,id:submissionId}),redirect:'error',signal:AbortSignal.timeout(8000)
  });
  return response.ok?await response.json():unavailable;
 }catch{return unavailable;}
}

export async function incoming(contactId:string,service:string,event:string,text:string,userId:string|null,channel:string|null=null,file?:any,verifiedWebhookPhone?:string){
 if(!Object.hasOwn(SERVICES,service))throw Error('Escolha um serviço.');
 const result=await rpc('ujn_ingest',{p_contact:contactId,p_service:service,p_event:event,p_text:file?'Arquivo: '+String(file.name).slice(0,240):text,p_channel:channel});const c=result.conversation;
 if(result.duplicate){if(file&&c.state!=='BOT')await saveFile(c,file,event);return {conversation:c.id,reply:result.reply,duplicate:true};}
 // Files addressed to a human are retained in the same private conversation.
 if(c.state!=='BOT'){if(file)await saveFile(c,file,event);return {conversation:c.id,waiting:true};}
 let response;
 let globalMenu;
 try{if(!verifiedWebhookPhone||service!=='revistas')globalMenu=(await api('/rest/v1/ujn_menu_settings?select=body&singleton=eq.true&limit=1'))[0]?.body;}catch{}
 try{response=await serviceTurn(c,{text,file,event,userId},{menu:globalMenu,academy:(uid:string,e:string,i:any)=>processTurn(uid,'ujn:'+e,channel?'whatsapp':'web',i),upload:(f:any)=>saveFile(c,f,event),publicSearch:officialMirrorSearch,privateStatus:verifiedEditorialStatus,editorSearch:editorOjsSearch,contextual:(message:string,serv:string)=>contextualFallback(message,serv,event),approvedEditorialAnswer:verifiedWebhookPhone?approvedEditorialAnswer:undefined,editorialStatus:verifiedWebhookPhone?(journal?:string,id?:string)=>whatsappEditorialStatus(verifiedWebhookPhone,journal,id):undefined});}catch(e){response={text:e.message||'Não foi possível concluir. Tente novamente.',choices:['Continuar','Falar com uma pessoa'],state:c.bot_state,handoff:false,links:[]};}
 const audit=response.intent?{intent:response.intent,result:response.auditResult||'answered',
  journal_code:response.journal||null,submission_id:response.submissionId||null,escalated:response.handoff}:undefined;
 const saved=await rpc('ujn_bot_reply',{p_id:c.id,p_event:event,p_revision:c.revision,p_text:response.text,p_payload:{text:response.text,choices:response.choices,links:response.links,source:response.source||"legacy_bot",audit},p_state:response.state,p_handoff:response.handoff});
 if(verifiedWebhookPhone&&service==='revistas'&&response.handoff&&saved.ok===true){
  await api('/rest/v1/ujn_ai_draft_queue','POST',{channel:'whatsapp',source_system:'ujn_whatsapp',
   source_external_id:event,intent:'editorial_handoff',suggested_reply:response.text,knowledge_ids:[],state:'NEEDS_REVIEW'})
   .catch(()=>console.error('editorial_review_queue_unavailable'));
 }
 return {conversation:c.id,reply:saved.paused?null:response};
}
export async function dispatch(outboxId:string,claim='ujn_outbox_claim'){
 const o=await rpc(claim,{p_id:id(outboxId)});if(!o)return {state:'UNCHANGED'};
 try{
 const config=await rpc('ujn_channel_config',{p_id:o.channel_id});if(!config?.enabled||!config.secrets?.token)throw Error('Canal desativado ou sem credenciais');
 const m=(await api('/rest/v1/ujn_messages?select=body,payload,conversation_id&id=eq.'+o.message_id))[0],c=await conversation(m.conversation_id);
 const owner=(await api('/rest/v1/ujn_contacts?select=user_id,phone&id=eq.'+c.contact_id))[0];if(owner?.user_id){const binding=await api('/rest/v1/academy_chat_links?select=user_id&user_id=eq.'+owner.user_id+'&phone=eq.'+o.phone+'&expires_at=gt.'+esc(new Date().toISOString()));if(!binding.length)throw Error('Vínculo da conta expirado. Consulte pelo portal.');}
 if(!c.last_customer_at||Date.now()-Date.parse(c.last_customer_at)>23*3600000){await api('/rest/v1/ujn_outbox?id=eq.'+o.id,'PATCH',{state:'NEEDS_TEMPLATE',lease_until:null,error:'Fora da janela de resposta. Aguarde nova mensagem ou use um template aprovado.'});return {state:'NEEDS_TEMPLATE'};}
 const links=(m.payload?.links||[]).map((l:any)=>l.label+': '+l.url).join('\n'),choices=(m.payload?.choices||[]).join(' · '),body=[m.body,links,choices?'Opções: '+choices:''].filter(Boolean).join('\n\n').slice(0,4096);
 const response=await fetch('https://graph.facebook.com/'+config.graph_version+'/'+config.phone_number_id+'/messages',{method:'POST',headers:{authorization:'Bearer '+config.secrets.token,'content-type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:o.phone,type:'text',text:{body,preview_url:false}}),signal:AbortSignal.timeout(15000)});const data=await response.json();if(!response.ok||!data.messages?.[0]?.id)throw Error('A Meta não confirmou o envio');
 await api('/rest/v1/ujn_outbox?id=eq.'+o.id,'PATCH',{state:'SENT',provider_id:data.messages[0].id,lease_until:null,error:null});return {state:'SENT'};
 }catch(e){await api('/rest/v1/ujn_outbox?id=eq.'+o.id,'PATCH',{state:'FAILED',lease_until:null,error:String(e.message).slice(0,200)});return {state:'FAILED'};}
}
export async function dispatchPending(outboxId:string){return dispatch(outboxId,'ujn_outbox_claim_pending');}
export async function flush(cid:string){const messages=await api('/rest/v1/ujn_messages?select=id&conversation_id=eq.'+id(cid)+'&order=created_at.desc&limit=20');if(!messages.length)return;const rows=await api('/rest/v1/ujn_outbox?select=id&message_id=in.('+messages.map((m:any)=>m.id).join(',')+')&state=in.(PENDING,FAILED)&attempts=lt.5&limit=10');for(const o of rows)await dispatch(o.id);}
