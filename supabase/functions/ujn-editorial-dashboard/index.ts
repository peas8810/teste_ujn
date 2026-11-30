const BASE=Deno.env.get("SUPABASE_URL")||"",SERVICE=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"",ANON=Deno.env.get("SUPABASE_ANON_KEY")||"";
const PAGE="<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"referrer\" content=\"no-referrer\"><title>Brain UJN • WhatsApp OJS</title><style>\n:root{font-family:system-ui,-apple-system,Segoe UI,Arial,sans-serif;color:#183345;background:#f3f6f8}*{box-sizing:border-box}body{margin:0}.layout{display:grid;grid-template-columns:230px minmax(0,1fr);min-height:100vh}aside{background:#113149;color:white;padding:28px 18px}aside strong{font-size:19px;letter-spacing:.04em}aside p{font-size:12px;color:#b5cfda}nav{margin-top:40px;background:#187765;padding:13px;border-radius:9px;font-weight:700}main{padding:35px;max-width:1480px;width:100%}h1{font-size:28px;margin:0 0 7px}h2{font-size:19px}.muted{color:#617582;font-size:13px}.row{display:flex;gap:12px;flex-wrap:wrap;align-items:center}.between{justify-content:space-between}.panel{background:white;border:1px solid #e0e7ea;border-radius:14px;padding:20px;margin-top:18px;box-shadow:0 4px 18px #16354b08}.metrics{display:grid;grid-template-columns:repeat(5,minmax(120px,1fr));gap:12px;margin-top:24px}.metric{background:white;border:1px solid #e1e9ec;border-radius:12px;padding:17px}.metric b{font-size:27px;display:block}.metric small{color:#617582}button{border:0;border-radius:8px;background:#087b65;color:#fff;padding:11px 16px;cursor:pointer;font-weight:650}button:disabled{opacity:.6}input,select{border:1px solid #bacbd1;border-radius:8px;padding:11px;font:inherit}table{border-collapse:collapse;width:100%;font-size:13px}th{text-align:left;font-size:12px;color:#657683;font-weight:650;background:#f3f7f8}th,td{padding:12px 10px;border-bottom:1px solid #edf0f2}td{vertical-align:top}section.scroll{overflow-x:auto}.status{font-size:11px;border-radius:15px;padding:5px 9px;background:#edf2f4;color:#4d6776;display:inline-block;white-space:nowrap}.status.ok{background:#e1f2ec;color:#04795b}.status.warn{background:#fff1d6;color:#98691a}.status.bad{background:#ffe6e3;color:#a23f36}.hide{display:none!important}#login{max-width:450px;margin:11vh auto;background:white;padding:34px;border-radius:16px;box-shadow:0 15px 45px #18384b12}#login input{display:block;width:100%;margin:12px 0}#login button{width:100%}.error{color:#ae3434}.small{font-size:12px}.pill{background:#e6efee;padding:8px 12px;border-radius:20px;color:#176957;font-size:13px}@media(max-width:900px){.layout{display:block}aside{padding:16px}aside nav{margin:12px 0 0;display:inline-block}main{padding:18px}.metrics{grid-template-columns:repeat(2,minmax(130px,1fr))}}\n</style></head><body><div id=\"login\"><h2>Brain UJN</h2><p class=\"muted\">Painel reservado à administração da Editora UJN. Utilize o acesso administrativo do ecossistema UJN.</p><form id=\"loginForm\"><label>E-mail administrativo<input required type=\"email\" id=\"username\" autocomplete=\"username\"></label><label>Senha<input required type=\"password\" id=\"password\" autocomplete=\"current-password\"></label><button>Entrar no painel</button></form><p id=\"loginError\" class=\"error small\"></p></div>\n<div id=\"dashboard\" class=\"layout hide\"><aside><strong>BRAIN UJN</strong><p>Central editorial • Editora UJN</p><nav>WhatsApp OJS</nav><p>REMUNOM · RSV · RJNM · JIRRS · NEXUS</p><p style=\"margin-top:40px\"><button id=\"logout\" style=\"background:#35566a\">Sair</button></p></aside><main><div class=\"row between\"><div><h1>WhatsApp OJS</h1><div class=\"muted\">Autorizações, manuscritos, entregas e respostas na central</div></div><div class=\"row\"><span id=\"stamp\" class=\"pill\">Atualização pendente</span><button id=\"refresh\">Atualizar</button></div></div>\n<div class=\"metrics\" id=\"metrics\"></div>\n<div class=\"panel\"><div class=\"row between\"><h2>Cadastros e autorizações</h2><div class=\"row\"><select id=\"journal\"><option value=\"\">Todas as revistas</option><option>REMUNOM</option><option>RSV</option><option>RJNM</option><option>JIRRS</option><option>NEXUS</option></select><input id=\"filter\" placeholder=\"Buscar e-mail, telefone ou manuscrito\"></div></div><section class=\"scroll\"><table><thead><tr><th>Autor / e-mail</th><th>WhatsApp</th><th>Revista / artigo</th><th>Aceite</th><th>Situação</th><th>Último envio</th><th>Ação</th></tr></thead><tbody id=\"contacts\"></tbody></table></section></div>\n<div class=\"panel\"><h2>Histórico de notificações</h2><section class=\"scroll\"><table><thead><tr><th>Data</th><th>Revista</th><th>Manuscrito</th><th>Movimentação</th><th>WhatsApp</th><th>Status</th><th>Erro</th></tr></thead><tbody id=\"deliveries\"></tbody></table></section></div>\n<div class=\"panel\"><h2>Respostas recebidas</h2><p class=\"muted\">Respostas registradas na central WhatsApp para números que constam no acompanhamento editorial. As mensagens podem ser de outros atendimentos realizados no mesmo número.</p><section class=\"scroll\"><table><thead><tr><th>Data</th><th>Telefone</th><th>Resposta</th></tr></thead><tbody id=\"replies\"></tbody></table></section></div>\n<p class=\"muted\">Os estados “enviado”, “entregue” e “lido” são diferentes. O acompanhamento de movimentações editoriais depende dos dados disponíveis na API do OJS.</p></main></div><script>\nconst BASE='https://jufnkfyvqgkrxsbctqqk.supabase.co',PUB='sb_publishable_Gw7GOqQKaGan1a-RnvHDhw_ePj9JLYY';let jwt='',snapshot=null;\nconst el=id=>document.getElementById(id),safe=v=>String(v==null?'':v).replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]));\nconst when=v=>v?new Date(v).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}):'—';\nfunction badge(v){let t=String(v||'PENDENTE');return '<span class=\"status '+(/ENTREG|DELIVERED|VERIFIED|LIDO|READ/.test(t)?'ok':/FAILED|BLOCKED|REJECT|ERRO/.test(t)?'bad':'warn')+'\">'+safe(t)+'</span>'}\nel('loginForm').onsubmit=async ev=>{ev.preventDefault();el('loginError').textContent='Autenticando…';try{const r=await fetch(BASE+'/auth/v1/token?grant_type=password',{method:'POST',headers:{'content-type':'application/json',apikey:PUB},body:JSON.stringify({email:el('username').value.trim(),password:el('password').value})});const d=await r.json();if(!r.ok||!d.access_token)throw Error('Credenciais inválidas.');jwt=d.access_token;await load();el('login').classList.add('hide');el('dashboard').classList.remove('hide');el('password').value='';el('loginError').textContent=''}catch(e){jwt='';el('loginError').textContent=e.message||'Acesso não autorizado'}};\nel('logout').onclick=()=>{jwt='';snapshot=null;el('dashboard').classList.add('hide');el('login').classList.remove('hide')};\nel('contacts').addEventListener('click',async event=>{\n const btn=event.target.closest('.bindbtn');if(!btn||!snapshot||!jwt)return;\n const record=snapshot.requests.find(x=>x.id===btn.dataset.id);if(!record)return;\n let journal=prompt('Em qual revista esse autor submeteu? REMUNOM, RSV, RJNM, JIRRS ou NEXUS:',record.journal_code||'REMUNOM');\n if(journal===null)return;journal=journal.trim().toUpperCase();\n if(!['REMUNOM','RSV','RJNM','JIRRS','NEXUS'].includes(journal)){alert('Revista inválida.');return}\n const raw=prompt('Informe o número do manuscrito confirmado no OJS para '+record.email+':',record.submission_id||'');\n if(raw===null)return;\n const number=Number(raw);\n if(!Number.isSafeInteger(number)||number<1||number>999999999){alert('Identificador inválido.');return}\n if(!confirm('CONFIRMAÇÃO ADMINISTRATIVA: você conferiu no OJS que '+record.email+' é autor(a) do manuscrito '+journal+' #'+number+' e deseja habilitar o WhatsApp informado no formulário?'))return;\n btn.disabled=true;\n try{\n  const r=await fetch(location.pathname+'?bind=1',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+jwt},\n   body:JSON.stringify({request_id:record.id,journal,submission_id:number,confirmed:true})});\n  const result=await r.json().catch(()=>({}));\n  if(!r.ok||!result.ok)throw Error(result.reason||result.error||'Vínculo não autorizado');\n  alert('Cadastro associado. Mensagem institucional registrada na fila; o Brain fará o envio automático.');\n  await load();\n }catch(e){alert('Não foi possível ativar: '+e.message)}finally{btn.disabled=false}\n});\n\nel('refresh').onclick=()=>load().catch(e=>alert(e.message));el('filter').oninput=render;el('journal').onchange=render;\nasync function load(){const r=await fetch(location.pathname+'?data=1',{headers:{authorization:'Bearer '+jwt}});if(!r.ok)throw Error(r.status===403?'Sua conta não possui permissão administrativa.':'Não foi possível carregar os dados.');snapshot=await r.json();if(!snapshot.ok)throw Error('Falha na consulta');render()}\nfunction render(){if(!snapshot)return;const s=snapshot,req=s.requests||[],rec=s.recipients||[],events=new Map((s.events||[]).map(x=>[x.id,x])),recMap=new Map(rec.map(x=>[x.id,x])),last=new Map();\nfor(const d of s.deliveries||[]){const e=events.get(d.event_id),r=recMap.get(d.recipient_id);if(r){const key=r.phone_e164+':'+r.journal_code+':'+r.submission_id;if(!last.has(key))last.set(key,d)}}\nconst counters=[['Cadastros',req.length],['Ativações concluídas',req.filter(x=>x.status==='VERIFIED').length],['Pendentes',req.filter(x=>x.status!=='VERIFIED').length],['Aceitas pela Meta',(s.deliveries||[]).filter(x=>['SENT','DELIVERED'].includes(x.state)).length],['Entregues',(s.deliveries||[]).filter(x=>x.delivered_at).length]];\nel('metrics').innerHTML=counters.map(x=>'<div class=\"metric\"><b>'+safe(x[1])+'</b><small>'+safe(x[0])+'</small></div>').join('');\nconst query=el('filter').value.toLowerCase().trim(),journal=el('journal').value;\nconst contacts=req.filter(x=>(!journal||x.journal_code===journal)&&(!query||[x.email,x.phone_e164,x.submission_id].join(' ').toLowerCase().includes(query)));\nel('contacts').innerHTML=contacts.map(x=>{const d=last.get(x.phone_e164+':'+x.journal_code+':'+x.submission_id);return '<tr><td>'+safe(x.email)+'</td><td>'+safe(x.phone_e164)+'</td><td>'+safe(x.journal_code||'Não associado')+(x.submission_id?' #'+safe(x.submission_id):'')+'</td><td>'+when(x.accepted_at)+'</td><td>'+badge(x.status==='VERIFIED'?'ATIVO':'PENDENTE DE VÍNCULO')+'</td><td>'+badge(d?.state||'SEM ENVIO')+'</td></tr>'}).join('')||'<tr><td colspan=\"7\" class=\"muted\">Nenhum registro encontrado.</td></tr>';\nel('deliveries').innerHTML=(s.deliveries||[]).slice(0,150).map(d=>{const e=events.get(d.event_id)||{},r=recMap.get(d.recipient_id)||{};return '<tr><td>'+when(d.created_at)+'</td><td>'+safe(e.journal_code)+'</td><td>'+safe(e.submission_id)+'</td><td>'+safe(e.event_type)+'</td><td>'+safe(r.phone_e164)+'</td><td>'+badge(d.read_at?'LIDO':d.delivered_at?'ENTREGUE':d.state)+'</td><td>'+safe(d.last_error_code||'—')+'</td></tr>'}).join('')||'<tr><td colspan=\"7\">Nenhuma notificação registrada.</td></tr>';\nel('replies').innerHTML=(s.inbound||[]).slice(0,100).map(m=>'<tr><td>'+when(m.created_at)+'</td><td>'+safe(m.phone)+'</td><td style=\"max-width:580px;overflow-wrap:anywhere\">'+safe(m.body)+'</td></tr>').join('')||'<tr><td colspan=\"3\" class=\"muted\">Nenhuma resposta encontrada para os números ativos.</td></tr>';\nel('stamp').textContent='Atualizado: '+when(s.updated_at)}\n</script></body></html>";
const json=(s:number,b:unknown)=>Response.json(b,{status:s,headers:{"cache-control":"no-store","access-control-allow-origin":"https://peas8810.github.io","access-control-allow-headers":"authorization,content-type","access-control-allow-methods":"GET,POST,OPTIONS","vary":"Origin"}});
async function db(path:string,method="GET",body?:unknown){
 const r=await fetch(BASE+"/rest/v1/"+path,{method,headers:{apikey:SERVICE,authorization:"Bearer "+SERVICE,"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("DB_"+r.status);if(r.status===204)return [];const t=await r.text();return t?JSON.parse(t):[];
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{"access-control-allow-origin":"https://peas8810.github.io","access-control-allow-headers":"authorization,content-type","access-control-allow-methods":"GET,POST,OPTIONS","vary":"Origin"}});
 const url=new URL(req.url);
 const isBind=req.method==="POST"&&url.searchParams.has("bind");
 const isCrm=req.method==="POST"&&url.searchParams.has("crm");
 const isTemplate=req.method==="POST"&&url.searchParams.has("template");
 if(req.method!=="GET"&&!isBind&&!isCrm&&!isTemplate)return json(405,{ok:false});
 if(req.method==="GET"&&!url.searchParams.has("data"))return new Response(PAGE,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer","content-security-policy":"default-src 'none'; connect-src 'self' https://jufnkfyvqgkrxsbctqqk.supabase.co; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"}});
 try{
  const token=(req.headers.get("authorization")||"").replace(/^Bearer /i,"");
  if(!token)return json(401,{ok:false,error:"login_required"});
  const u=await fetch(BASE+"/auth/v1/user",{headers:{apikey:ANON,authorization:"Bearer "+token},signal:AbortSignal.timeout(7500)});
  if(!u.ok)return json(401,{ok:false,error:"login_invalid"});
  const user=await u.json();
  if(typeof user.id!=="string")return json(401,{ok:false});
  const admins=await db("academy_admin_members?select=role&enabled=eq.true&user_id=eq."+encodeURIComponent(user.id)+"&limit=1");
  if(!admins.some((x:any)=>x.role==="SUPER_ADMIN"))return json(403,{ok:false,error:"not_an_administrator"});
  const bridge=await db("rpc/ujn_editorial_bridge_secret","POST",{});
  if(typeof bridge!=="string"||!/^[a-f0-9]{64}$/.test(bridge))return json(503,{ok:false});
  if(isTemplate){
    if(Number(req.headers.get("content-length")||0)>1500)return json(413,{ok:false});
    const b=await req.json().catch(()=>({}));
    if(!["get_status","submit_template","refresh_status"].includes(b.action))
      return json(422,{ok:false,error:"invalid_action"});
    if(b.action==="submit_template"&&(!/^\d{6,30}$/.test(String(b.waba_id||""))||b.confirmed!==true))
      return json(422,{ok:false,error:"invalid_waba_or_confirmation"});
    const r=await fetch(BASE+"/functions/v1/ujn-editorial-link-template-manager",{
      method:"POST",headers:{"content-type":"application/json","x-ujn-editorial-bridge":bridge},
      body:JSON.stringify({action:b.action,waba_id:b.action==="submit_template"?String(b.waba_id):undefined,
        confirmed:b.confirmed===true}),signal:AbortSignal.timeout(30000),redirect:"error"
    });
    const data=await r.json().catch(()=>({}));
    return json(r.status,data);
  }
  if(isCrm){
    if(Number(req.headers.get("content-length")||0)>4500)return json(413,{ok:false});
    const b=await req.json().catch(()=>({}));
    if(b.action==="manual_contact"){
      const email=typeof b.email==="string"?b.email.trim().toLowerCase():"";
      const phone=typeof b.phone==="string"?b.phone.trim():"";
      if(email.length>254||!/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(email)||!/^\+[1-9][0-9]{7,14}$/.test(phone.replace(/[\s()\-.]/g,"")))
        return json(422,{ok:false,error:"E-mail ou WhatsApp inválido"});
      const r=await fetch("https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-editorial-manual-contact",{
        method:"POST",headers:{"content-type":"application/json","x-ujn-editorial-bridge":bridge},
        body:JSON.stringify({action:"upsert_contact",email,phone,actor_id:user.id,requested_by_author:b.requested_by_author===true,request_evidence_ref:b.request_evidence_ref||"",journal:b.journal||null,submission_id:b.submission_id||null}),
        signal:AbortSignal.timeout(16000),redirect:"error"
      });
      const result=await r.json().catch(()=>({}));
      return json(r.status,result);
    }
    if(b.action==="activation_contact_edit"){
      if(typeof b.request_id!=="string"||!/^[0-9a-f-]{36}$/i.test(b.request_id)||
        typeof b.expected_updated_at!=="string")return json(422,{ok:false,error:"Registro inválido"});
      const r=await fetch("https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-editorial-manual-contact",{
        method:"POST",headers:{"content-type":"application/json","x-ujn-editorial-bridge":bridge},
        body:JSON.stringify({action:"edit_activation_contact",request_id:b.request_id,actor_id:user.id,
          expected_updated_at:b.expected_updated_at,email:b.email,phone:b.phone,
          journal:b.journal||null,submission_id:b.submission_id||null}),
        signal:AbortSignal.timeout(16000),redirect:"error"
      });
      const data=await r.json().catch(()=>({}));
      return json(r.status,data);
    }
    if(b.action==="manual_contact_edit"){
      if(typeof b.contact_id!=="string"||!/^[a-f0-9-]{36}$/i.test(b.contact_id)||
        typeof b.expected_updated_at!=="string"||b.expected_updated_at.length>45)
       return json(422,{ok:false,error:"Registro inválido ou desatualizado"});
      const email=typeof b.email==="string"?b.email.trim().toLowerCase():"";
      const phone=typeof b.phone==="string"?b.phone.trim():"";
      if(email.length>254||!/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(email)||
        !/^\+[1-9][0-9]{7,14}$/.test(phone.replace(/[\s()\-.]/g,"")))
       return json(422,{ok:false,error:"E-mail ou WhatsApp inválido"});
      const r=await fetch("https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-editorial-manual-contact",{
       method:"POST",headers:{"content-type":"application/json","x-ujn-editorial-bridge":bridge},
       body:JSON.stringify({action:"edit_contact",contact_id:b.contact_id,actor_id:user.id,
         expected_updated_at:b.expected_updated_at,email,phone,
         journal:b.journal||null,submission_id:b.submission_id||null}),
       signal:AbortSignal.timeout(16000),redirect:"error"
      });
      const result=await r.json().catch(()=>({}));
      return json(r.status,result);
    }
    if(b.action==="set_sla"){
      const first=Number(b.first_response_minutes),followup=Number(b.followup_minutes);
      if(!Number.isInteger(first)||!Number.isInteger(followup)||first<5||first>1440||followup<15||followup>10080)
        return json(422,{ok:false,error:"SLA inválido"});
      await db("ujn_editorial_crm_sla_settings?id=eq.true","PATCH",{
        first_response_minutes:first,followup_minutes:followup,updated_by:user.id,updated_at:new Date().toISOString()});
      return json(200,{ok:true});
    }
    if(b.action==="contact_metadata"){
      const digits=String(b.phone||"").replace(/\D/g,"");
      if(!/^[1-9][0-9]{7,14}$/.test(digits))return json(422,{ok:false,error:"Telefone inválido"});
      const priority=String(b.priority||"NORMAL");
      const labels=Array.isArray(b.labels)?b.labels.map((x:any)=>String(x).trim()).filter(Boolean):[];
      const note=String(b.internal_note||"");
      if(!["URGENTE","ALTA","NORMAL","BAIXA"].includes(priority)||labels.length>8||
        labels.some((x:string)=>x.length>28)||note.length>3000)
        return json(422,{ok:false,error:"Dados inválidos"});
      const contactExists=await db("ujn_contacts?select=id&phone=eq."+digits+"&limit=1");
      let registered=contactExists.length>0;
      if(!registered){
        const check=await fetch("https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-editorial-dashboard-read",{
          method:"POST",headers:{"x-ujn-editorial-bridge":bridge,"content-type":"application/json"},
          body:JSON.stringify({action:"admin_dashboard_read"}),signal:AbortSignal.timeout(12000)});
        if(!check.ok)throw Error("brain_unavailable");
        const authorData=await check.json();
        registered=(authorData.requests||[]).some((x:any)=>String(x.phone_e164||"").replace(/\D/g,"")===digits);
      }
      if(!registered)return json(404,{ok:false,error:"Número não encontrado"});
      const existing=await db("ujn_editorial_crm_contact_meta?select=phone&phone=eq."+digits+"&limit=1");
      const payload={phone:digits,priority,labels,internal_note:note,updated_by:user.id,updated_at:new Date().toISOString()};
      if(existing.length)await db("ujn_editorial_crm_contact_meta?phone=eq."+digits,"PATCH",payload);
      else await db("ujn_editorial_crm_contact_meta","POST",payload);
      return json(200,{ok:true});
    }
    return json(422,{ok:false,error:"Ação inválida"});
  }
  if(isBind){
    if(Number(req.headers.get("content-length")||0)>2500)return json(413,{ok:false});
    const b=await req.json().catch(()=>({}));
    if(typeof b.request_id!=="string"||!/^[0-9a-f-]{36}$/i.test(b.request_id)||
       !["REMUNOM","RSV","RJNM","JIRRS","NEXUS"].includes(b.journal)||
       !Number.isSafeInteger(b.submission_id)||b.submission_id<1||b.confirmed!==true)
      return json(422,{ok:false,error:"invalid_binding"});
    const resp=await fetch("https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-editorial-admin-bind",{
      method:"POST",headers:{"content-type":"application/json","x-ujn-editorial-bridge":bridge},
      body:JSON.stringify({action:"bind_consented_author",request_id:b.request_id,journal:b.journal,
        submission_id:b.submission_id,admin_user_id:user.id,confirmed:true}),
      signal:AbortSignal.timeout(12000)});
    const result=await resp.json().catch(()=>({}));
    return json(resp.status,result);
  }
  const [main,central]=await Promise.all([
   fetch("https://leytqsyfrmzhectatcqm.supabase.co/functions/v1/ujn-editorial-dashboard-read",{method:"POST",headers:{"x-ujn-editorial-bridge":bridge,"content-type":"application/json"},body:JSON.stringify({action:"admin_dashboard_read"}),signal:AbortSignal.timeout(20000)}),
   db("ujn_editorial_admin_inbound_v?select=phone,body,created_at&order=created_at.desc&limit=250")
  ]);
  if(!main.ok)throw Error("brain_unavailable");
  const response=await main.json();
  if(!response.ok)throw Error("brain_data_unavailable");
  const numbers=new Set((response.recipients||[]).filter((x:any)=>x.consent_at&&x.verified_at&&!x.revoked_at).map((x:any)=>String(x.phone_e164||"").replace(/\D/g,"")));
  const contactPhones=new Set((response.requests||[]).filter((x:any)=>x.consent_editorial).map((x:any)=>String(x.phone_e164||"").replace(/\D/g,"")));
  const registeredNumbers=new Set([...numbers,...contactPhones]);
  const inbound=central.filter((x:any)=>registeredNumbers.has(String(x.phone||"").replace(/\D/g,"")));
  const centralContacts:any[]=[];
  for(let offset=0;offset<20000;offset+=1000){
    const page=await db("ujn_contacts?select=id,phone&phone=not.is.null&order=id.asc&limit=1000&offset="+offset);
    centralContacts.push(...page);
    if(page.length<1000)break;
  }
  const chosenContacts=centralContacts.filter((x:any)=>registeredNumbers.has(String(x.phone||"").replace(/\D/g,"")));
  let chats:any[]=[];
  if(chosenContacts.length){
   const ids=chosenContacts.map((x:any)=>x.id).join(",");
   const rows=await db("ujn_conversations?select=id,contact_id,service_id,state,assigned_to,revision,last_customer_at,updated_at&contact_id=in.("+ids+")&order=updated_at.desc&limit=250");
   const phoneById=new Map(chosenContacts.map((x:any)=>[x.id,x.phone]));
   chats=rows.map((x:any)=>({...x,phone:phoneById.get(x.contact_id)}));
  }
  const ecosystemServices = ["academy", "editora", "plagia"];
  const ecosystemConversations = await Promise.all(ecosystemServices.map(async (service) => {
   const columns = "id,contact_id,service_id,state,assigned_to,revision,last_customer_at,updated_at,ujn_contacts!inner(phone)";
   const rows:any[] = [];
   for (let offset = 0; ; offset += 500) {
    const page = await db("ujn_conversations?select="+columns+"&service_id=eq."+service+
      "&ujn_contacts.phone=not.is.null&order=updated_at.desc,id&limit=500&offset="+offset);
    rows.push(...page);
    if (page.length < 500) break;
   }
   return rows.map(({ujn_contacts:contact,...row}:any) => ({...row, phone:contact.phone}));
  }));
  chats = [...new Map([...chats,...ecosystemConversations.flat()].map((row:any) => [row.id,row])).values()]
   .sort((a:any,b:any) => Date.parse(b.updated_at)-Date.parse(a.updated_at));
  // Unified history: all human, bot and customer messages from the same
  // authorized Central UJN conversations, including outbox status when stored.
  let centralMessages:any[]=[];
  if(chats.length){
    const conversationIds=[...new Set(chats.map((x:any)=>x.id))].slice(0,120).join(",");
    const msgs=await db("ujn_messages?select=id,conversation_id,sender,body,created_at&conversation_id=in.("+conversationIds+")&order=created_at.desc&limit=600");
    const ids=msgs.filter((x:any)=>x.sender==="AGENT"||x.sender==="BOT").map((x:any)=>x.id).slice(0,250);
    const outbox=ids.length?await db("ujn_outbox?select=message_id,state,created_at,error&message_id=in.("+ids.join(",")+")&limit=300"):[];
    const byId=new Map(outbox.map((x:any)=>[x.message_id,x]));
    centralMessages=msgs.map((x:any)=>{
      const status:any=byId.get(x.id)||{};
      return {...x,delivery_state:status.state||null,delivery_error:status.error||null};
    });
  }
  const [crmMetrics,slaRows,contactMeta]=await Promise.all([
    db("ujn_editorial_crm_conversation_metrics_v?select=*&order=updated_at.desc&limit=500"),
    db("ujn_editorial_crm_sla_settings?select=first_response_minutes,followup_minutes,updated_at&id=eq.true&limit=1"),
    db("ujn_editorial_crm_contact_meta?select=phone,priority,labels,internal_note,updated_at&limit=500")
  ]);
  const crm=crmMetrics.filter((x:any)=>registeredNumbers.has(String(x.phone||"").replace(/\D/g,"")));
  return json(200,{...response,central_contacts:centralContacts,inbound,chats,central_messages:centralMessages,crm,sla:slaRows[0]||{first_response_minutes:30,followup_minutes:120},contact_meta:contactMeta.filter((x:any)=>registeredNumbers.has(String(x.phone||"").replace(/\D/g,"")))});
 }catch(e){console.error("editorial_dashboard_failed",String(e).slice(0,90));return json(503,{ok:false,error:"temporarily_unavailable"})}
});