export const SERVICES={revistas:'Acompanhamento das revistas',academy:'Academy',escrita:'ArticleGenius',articlerun:'Submissão de artigos',suporte:'Informações e atendimento',editora:'Editora',plagia:'PlagIA'};
export function normalize(s){return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();}
export function resolveService(text){const t=normalize(text);return Object.entries(SERVICES).find(([k,v])=>t===k||t===normalize(v))?.[0]||({'1':'revistas','2':'academy','3':'escrita','4':'articlerun','5':'suporte','6':'editora','7':'plagia'}[t]);}
export const serviceMenu=()=>Object.values(SERVICES);
export function validQuestions(raw){if(!Array.isArray(raw)||raw.length>12)throw Error('Use até 12 perguntas.');const keys=new Set();for(const q of raw){if(!/^[a-z][a-z0-9_]{0,30}$/.test(q.key)||keys.has(q.key)||typeof q.label!=='string'||q.label.trim().length<3||q.label.length>250)throw Error('Pergunta inválida ou identificador repetido.');keys.add(q.key);}return raw;}
export async function serviceTurn(c,input,dep){
 const text=String(input.text||''),t=normalize(text),state=structuredClone(c.bot_state||{}),flow=c.flow_snapshot;
 const response=(body,choices=[],handoff=false,links=[])=>({state,text:body,choices,handoff,links});
 if(t==='falar com uma pessoa'||t==='falar com a equipe')return response('Sua conversa entrou na fila da equipe. Você pode continuar enviando informações por aqui. O assistente ficará pausado até o atendimento ser devolvido.',[],true);

 // EDITORIAL SELF-SERVICE: public information only. Never disclose private manuscripts here.
 if(c.service_id==='revistas'){
  const magazines={
   REMUNOM:{name:'REMUNOM',url:'https://remunom.ojsbr.com/multidisciplinar',consult:'https://remunom.ojsbr.com/multidisciplinar/declaracoes/consulta'},
   JIRRS:{name:'JIRRS',url:'https://jirrs.org.uk/jirrs',consult:'https://jirrs.org.uk/jirrs/declaracoes/consulta'},
   NEXUS:{name:'Nexus Science Review',url:'https://nexussr.org.uk/nexussr',consult:'https://nexussr.org.uk/nexussr/declaracoes/consulta'},
   RSV:{name:'RSV',url:'https://rsv.ojsbr.com/rsv',consult:'https://rsv.ojsbr.com/rsv/declaracoes/consulta'},
   RJNM:{name:'RJNM',url:'https://jrnm.ojsbr.com/juridica',consult:'https://jrnm.ojsbr.com/juridica/declaracoes/consulta'}
  };
  const withNavigation=(navigation, body, choices)=>({...response(body,choices),whatsappNavigation:navigation});
  const results=(body,hasMore=false)=>withNavigation(hasMore?'resultMore':'result',body,['REVISTAS','5 — Digite sua dúvida','Falar com uma pessoa']);
  const clearResults=()=>{delete state.articleResultPages;delete state.articleResultOffset;};
  const list="*Escolha uma das 5 revistas:*\n• REMUNOM\n• JIRRS\n• NEXUS\n• RSV\n• RJNM\n\nEscreva a revista para consultar por *DOI* ou *nome do autor*.\nPara voltar ao início, digite MENU.";
  if(t==='revistas'||t==='revista'||t==='outra revista'||t==='escolher revista'){delete state.journal;clearResults();return withNavigation('journals',list,['REMUNOM','JIRRS','NEXUS','RSV','RJNM']);}
  const found=Object.keys(magazines).find(key=>t===normalize(key)||t===normalize(magazines[key].name));
  if(found){
   state.journal=found;
   clearResults();
   state.waiting_article_search=false;
   return withNavigation('journal',"*"+magazines[found].name+"* — como podemos ajudar?\n\n• STATUS — consultar por DOI ou nome do autor\n• DECLARAÇÃO — consultar documentos públicos\n• SUBMETER — abrir ArticleRun\n• NORMAS — acessar a revista\n• REVISTAS — escolher outra publicação\n• FALAR COM UMA PESSOA — atendimento humano",['STATUS','DECLARAÇÃO','SUBMETER','NORMAS','REVISTAS']);
  }
  const journal=magazines[state.journal];
  if(!journal){
   if(t==='status'||t==='andamento'||t==='acompanhar'||t==='declaracao'||t==='declaracoes'||t==='submeter'||t==='normas')
    return withNavigation('journals',"Primeiro informe a revista.\n\n"+list,['REMUNOM','JIRRS','NEXUS','RSV','RJNM']);
   if(typeof dep.contextual==="function"){
    try{
     const idea=await dep.contextual(text,"revistas");
     if(idea?.text)return {...withNavigation('journals',idea.text,["REMUNOM","JIRRS","NEXUS","RSV","RJNM"]),source:idea.source};
    }catch{}
   }
   return withNavigation('journals',"Bem-vindo(a) à área de *Revistas científicas UJN*.\n\n"+list,['REMUNOM','JIRRS','NEXUS','RSV','RJNM']);
  }


  if(t==='mais opcoes')
   return withNavigation('journalOptions','*'+journal.name+' › Mais opções*\n\nDigite SUBMETER, NORMAS ou REVISTAS. Para enviar uma dúvida, digite 5. Para atendimento humano, digite FALAR COM A EQUIPE.', ['SUBMETER','NORMAS','REVISTAS','5 — Digite sua dúvida','Falar com a equipe']);

  const articleLine=(a,i)=>(i+1)+". *"+String(a.title||"").slice(0,200)+"*\nID: "+a.id+
  (a.authors?"\nAutores: "+String(a.authors).slice(0,250):"")+
  "\nSituação: "+a.status+(a.submitted_at?"\nData de submissão: "+a.submitted_at:"")+
  (a.doi?"\nDOI: https://doi.org/"+encodeURI(a.doi):"")+
  (Array.isArray(a.links)&&a.links.length?"\n"+a.links.filter(l=>l.url&&l.label).slice(0,2).map(l=>l.label+": "+l.url).join("\n"):"");
  if(t==="mais"&& !state.articleResultPages?.length)return results("Digite o nome do autor, o título ou o DOI para fazer uma busca.");
  if(t==="mais"&&Array.isArray(state.articleResultPages)&&state.articleResultPages.length){
   const offset=Number(state.articleResultOffset||0),chunk=state.articleResultPages.slice(offset,offset+2);
   if(!chunk.length)return results("Todos os resultados desta consulta já foram apresentados. Envie outro nome, título ou DOI.");
   const rows=chunk.map((a,i)=>articleLine(a,offset+i)).join("\n\n");
   state.articleResultOffset=offset+chunk.length;
   return results("*"+journal.name+" › Mais resultados*\n\n"+rows+
     (state.articleResultOffset<state.articleResultPages.length?"\n\nDigite MAIS para continuar.":"\n\nFim dos resultados desta consulta. Para pesquisar novamente, envie outro termo."),
     state.articleResultOffset<state.articleResultPages.length);
  }
  const normalizedQuery=text.trim().replace(/^(?:autor|doi|título|titulo)\s*:\s*/i,"").trim();
  const doiQuery=/^(?:https?:\/\/(?:dx\.)?doi\.org\/)?10\.\d{4,9}\/\S+$/i.test(normalizedQuery);
  const titleQuery=/^(?:título|titulo)\s*:/i.test(text.trim());
  const isControl=/^(?:mais|status|andamento|acompanhar|normas|submeter|declaracao|declaracoes|revistas|menu|informacoes)$/i.test(t);
  if(state.waiting_article_search&&!isControl&&normalizedQuery.length>=3&&normalizedQuery.length<=120){
   if(/^\d+$/.test(normalizedQuery))return response("A consulta é feita por *DOI*, *título* ou *nome do autor*.\n\nExemplos:\nDOI: 10.66104/7y0mwb41\nAUTOR: Maria Thereza Sarmento Nascimento",["REVISTAS","Falar com uma pessoa"]);
   clearResults();
   const term=doiQuery?normalizedQuery.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,""):normalizedQuery;
   try{
    const result=await dep.publicSearch(state.journal,(doiQuery?"DOI: ":titleQuery?"TÍTULO: ": /^(?:autor)\s*:/i.test(text.trim())?"AUTOR: ":"")+term);
    if(result.error)return results("A página oficial de consulta de *"+journal.name+"* não retornou dados verificáveis neste momento. Não é possível concluir se existe uma submissão com esses dados.\n\nTente outro DOI ou nome do autor.");
    if(!result.items?.length)return results("Nenhum artigo foi confirmado nos sistemas de consulta de *"+journal.name+"* com os dados informados. Verifique o nome completo, DOI ou título e tente novamente.");
    state.articleResultPages=result.items.slice(0,8);
    state.articleResultOffset=Math.min(2,state.articleResultPages.length);
    const rows=state.articleResultPages.slice(0,2).map((a,i)=>articleLine(a,i)).join("\n\n");
    return results("*"+journal.name+" › Resultados*\n\n"+rows+(state.articleResultOffset<state.articleResultPages.length?"\n\nDigite MAIS para ver os próximos resultados.":"")+"\n\nPara pesquisar novamente, envie outro nome, título ou DOI. Para trocar de revista, escreva REVISTAS.",state.articleResultOffset<state.articleResultPages.length);
   }catch{return results("Não foi possível concluir a consulta oficial. Tente novamente ou fale com a equipe.");}
  }
  if(t==='status'||t==='andamento'||t==='acompanhar'||t==='meu artigo'||t==='movimentacoes'||t==='movimentacao'){
   state.waiting_article_search=true;
   clearResults();
   return withNavigation('search',"*"+state.journal+" › Buscar artigo" + "*\n\nPesquise por *nome do autor*, *título* ou *DOI*.\n\nExemplos:\nDOI: 10.66104/7y0mwb41\nAUTOR: Maria Thereza Sarmento Nascimento\nTÍTULO: Reconhecimento de novas estruturas familiares\n\nVou consultar a página oficial e, quando necessário, a integração editorial. O resultado aparecerá aqui. Não serão exibidos pareceres nem links administrativos.",["REVISTAS","5 — Digite sua dúvida","Falar com uma pessoa"]);
  }
  if(t==='declaracao'||t==='declaracoes'||t==='certificado'||t==='consultar declaracao'){
   return {...response("*"+state.journal+" › Declarações"+"*\n\nConsulte os documentos públicos nesta página:\n"+journal.consult+"\n\nAlguns documentos podem exigir autenticação ou os dados do artigo.",['STATUS','REVISTAS'],false,[{label:'Consultar declarações',url:journal.consult}]),whatsappNavigation:'journalPage'};
  }
  if(t==='submeter'||t==='submissao'||t==='enviar artigo'){
   return {...response("*"+state.journal+" › Submeter artigo"+"*\n\nO envio oficial do manuscrito, arquivos e autoria acontece no ArticleRun:\nhttps://www.articlerun.org/submeter\n\nSelecione "+journal.name+" no sistema. O número de submissão é confirmado pelo OJS/ArticleRun, não por esta conversa.",['STATUS','REVISTAS'],false,[{label:'ArticleRun',url:'https://www.articlerun.org/submeter'}]),whatsappNavigation:'journalPage'};
  }
  if(t==='normas'||t==='site'||t==='revista'||t==='sobre'||t==='publicacao'){
   return {...response("*"+state.journal+" › Normas*\n\nConsulte o escopo, as diretrizes aos autores, as políticas e as informações editoriais no site oficial:\n"+journal.url+"\n\nA Central não garante aceite ou prazo editorial.",['SUBMETER','STATUS','REVISTAS'],false,[{label:'Site da revista',url:journal.url}]),whatsappNavigation:'journalPage'};
  }
  if(t.includes('prazo')||t.includes('demora')||t.includes('quanto tempo'))
   return response("Os prazos dependem da revista e da etapa editorial. O atendimento não pode prometer datas de aceite, revisão ou publicação.\n\nPara conferir a etapa registrada no OJS, digite STATUS. Para informações oficiais de prazo, digite NORMAS.",['STATUS','NORMAS','Falar com uma pessoa']);
  if(t.includes('parecer')||t.includes('revisao')||t.includes('avaliacao'))
   return response("O artigo pode passar por triagem editorial e avaliação por pares. Somente a equipe editorial da revista confirma decisões, solicitações de ajustes e pareceres destinados ao autor.\n\nDigite STATUS para acompanhar dados autorizados da submissão.",['STATUS','NORMAS','Falar com uma pessoa']);
  if(t.includes('doi')||t.includes('indexacao')||t.includes('scopus'))
   return response("Informações de DOI, indexação e políticas editoriais devem ser verificadas na página oficial da revista. Um DOI não equivale à aceitação por uma base indexadora.\n\nDigite NORMAS para acessar a revista.",['NORMAS','Falar com uma pessoa']);
  if(t.includes('taxa')||t.includes('preco')||t.includes('valor')||t.includes('pagamento'))
   return response("Valores e condições de publicação devem ser verificados diretamente nas políticas oficiais da revista. Não efetue pagamentos por links enviados sem validação institucional.\n\nDigite NORMAS para consultar o site ou FALAR COM UMA PESSOA.",['NORMAS','Falar com uma pessoa']);
  if(t==='informacoes'||t==='iniciar atendimento'||t==='ajuda'||t==='opcoes'||t==='opções')
   return response("*"+journal.name+"*: escolha STATUS, DECLARAÇÃO, SUBMETER ou NORMAS.\nPara outra revista, escreva REVISTAS.",['STATUS','DECLARAÇÃO','SUBMETER','NORMAS','REVISTAS']);
  if(input.file)return response("Para submeter manuscritos use o ArticleRun. Arquivos enviados por aqui não são submissões OJS.\nhttps://www.articlerun.org/submeter",['SUBMETER','Falar com uma pessoa']);
  // Contextual 2.0 is consulted ONLY after every existing menu/OJS rule has had precedence.
  if(typeof dep.contextual==="function"){
   try{
    const idea=await dep.contextual(text,"revistas");
    if(idea?.text)return {...response(idea.text,["STATUS","REVISTAS","Falar com uma pessoa"]),source:idea.source};
   }catch{ /* Do not interrupt the original bot. */ }
  }
  return response("Entendi sua dúvida sobre "+journal.name+".\n\nPara informações verificáveis, escolha STATUS, DECLARAÇÃO, SUBMETER ou NORMAS. Se sua dúvida é diferente, escreva FALAR COM UMA PESSOA para atendimento da equipe.",['STATUS','DECLARAÇÃO','SUBMETER','NORMAS','Falar com uma pessoa']);
 }
 if(c.service_id==='articlerun'){
   return response("*Submissão de artigos — Editora UJN*\n\nEnvie seu artigo no sistema ArticleRun:\nhttps://www.articlerun.org/submeter\n\nLá você escolhe a revista, informa título/autores e anexa os arquivos. A confirmação de submissão e o identificador editorial devem vir do OJS/ArticleRun.\n\nDepois, para acompanhar o artigo, digite MENU e escolha 1 — Revistas.\n\nNão envie o manuscrito neste WhatsApp como forma de submissão.",['Revistas','Falar com uma pessoa'],false,[{label:'Submeter no ArticleRun',url:'https://www.articlerun.org/submeter'}]);
 }
 if(c.service_id==='escrita'){
  return response('ArticleGenius: https://www.articlegenius.org/',[],false,[{label:'ArticleGenius',url:'https://www.articlegenius.org/'}]);
 }
 if(c.service_id==='suporte'&&['informacoes','informacao','duvidas','ajuda','opcoes','iniciar atendimento'].includes(t)){
  return response("*5. INFORMAÇÕES E ATENDIMENTO — EDITORA UJN*\n\nDigite sua dúvida com suas próprias palavras e vamos tentar responder por aqui. Nosso assistente consulta informações editoriais, as cinco revistas e orientações presentes no histórico de atendimento para responder com mais precisão.\n\nSe o assunto for um artigo, informe a revista e o número da submissão. Informações individuais são fornecidas somente após verificação do vínculo com o autor.\n\nPara falar diretamente com a equipe, digite *FALAR COM UMA PESSOA*.\n\nDigite *MENU* para voltar às cinco opções.",['MENU','Falar com uma pessoa']);
 }
 if(c.service_id==='editora'){
  return response('*Editora UJN — Publicação de Livro*\n\nConheça os serviços editoriais, consulte os planos ou envie sua proposta de livro ou e-book. Para tratar de uma proposta com a equipe, digite *FALAR COM UMA PESSOA*.',['Falar com uma pessoa'],false,[{label:'Catálogo e planos',url:'https://publisherujn.com/editora/'},{label:'Enviar proposta de livro',url:'https://publisherujn.com/editora/publicar/'}]);
 }
 if(c.service_id==='plagia'){
  return response('*PlagIA — Análise de similaridade*\n\nAcesse sua conta para analisar um documento ou consultar seus relatórios. Para atendimento, digite *FALAR COM UMA PESSOA*.',['Falar com uma pessoa'],false,[{label:'Abrir o PlagIA',url:'https://www.protocolo.me/plagio/'}]);
 }
 if(c.service_id==='academy'){
  if(!input.userId){
   if(t==='validar certificado')return response('Use o código de validação impresso no certificado.',['Falar com uma pessoa'],false,[{label:'Validar certificado',url:'https://www.protocolo.me/academy/validar/'}]);
   if(t==='regras')return response('Consulte os critérios e as regras do Academy.',['Falar com uma pessoa'],false,[{label:'Regulamento Academy',url:'https://www.protocolo.me/academy/regulamento/'}]);
   return response('*Academy*\n\nPara consultar pedidos, documentos, pagamentos e certificados, conecte sua conta pelo Portal do Aluno. Entre ou crie sua conta, abra *Conversar também pelo WhatsApp* e toque em *Gerar código para conectar WhatsApp*. Envie o código aqui para vincular este número. Depois, digite *2*.',['Validar certificado','Regras','Falar com uma pessoa'],false,[{label:'Portal do Aluno — conectar WhatsApp',url:'https://www.protocolo.me/academy/portal/#academy-chat'}]);
  }
  const r=await dep.academy(input.userId,input.event,{text,file:input.file});return response(r.text,[...(r.choices||[]).filter(x=>x!=='Falar com a equipe'),'Falar com uma pessoa'],false,r.links||[]);
 }
 if(input.file){await dep.upload(input.file);return response('Arquivo recebido na central UJN. O recebimento não significa submissão à revista. Continue a conversa ou fale com a equipe.',['Continuar','Falar com uma pessoa']);}
 if(t==='regras'||t==='informacoes')return response(flow.knowledge||'A equipe pode esclarecer as regras deste serviço.',['Iniciar atendimento','Falar com uma pessoa']);
 const qs=flow.questions||[];
 if(t==='iniciar atendimento'||t==='corrigir'){state.answers={};state.step=0;return response(qs[0]?.label||flow.welcome,['Falar com uma pessoa'],!qs.length);}
 if(t==='confirmar encaminhamento'&&state.step==='confirm'){state.confirmed=true;state.confirmed_at=new Date().toISOString();return response(c.service_id==='articlerun'?'Recebemos os dados na central UJN. Ainda NÃO houve submissão externa. A equipe verificará o arquivo e a integração com ArticleRun antes de encaminhar. Você pode anexar o manuscrito aqui.':'Recebemos sua solicitação. A equipe vai continuar o atendimento. Você pode enviar os documentos necessários aqui.',[],true);}
 if(state.step==='confirm')return response('Confira as informações:\n'+qs.map(q=>q.label+'\n'+state.answers[q.key]).join('\n\n')+'\n\nConfirma o encaminhamento para a equipe?',['Confirmar encaminhamento','Corrigir','Falar com uma pessoa']);
 if(Number.isInteger(state.step)&&qs[state.step]){if(t==='continuar')return response(qs[state.step].label,['Falar com uma pessoa']);if(text.trim().length<2||text.length>2500)return response('Escreva uma resposta de 2 a 2.500 caracteres.\n'+qs[state.step].label,['Falar com uma pessoa']);state.answers[qs[state.step].key]=text.trim();state.step++;if(state.step<qs.length)return response(qs[state.step].label,['Falar com uma pessoa']);state.step='confirm';return response('Confira as informações:\n'+qs.map(q=>q.label+'\n'+state.answers[q.key]).join('\n\n')+'\n\nConfirma o encaminhamento para a equipe?',['Confirmar encaminhamento','Corrigir','Falar com uma pessoa']);}
 const globalMenu=[
 'Bem-vindo(a) à *Editora UJN*! Escolha como podemos ajudar:',
 '',
 '1. *Revistas científicas* — acompanhamento e declarações',
 '2. *Academy* — certificados, solicitações e pagamentos',
 '3. *ArticleGenius* — escrita e revisão de artigos',
 '4. *Submissão pelo celular* — link ArticleRun',
 '5. *Informações e atendimento* — dúvidas e suporte',
 '',
 '*Acessos úteis:*',
 'Academy: https://www.protocolo.me/academy/',
 'Submissões: https://www.articlerun.org/submeter',
 'Portal UJN: https://peas8810.github.io/teste_ujn/',
 '',
 'Para escolher outro serviço, digite *TROCAR SERVIÇO*.',
 'Para iniciar o serviço atual, digite *INICIAR ATENDIMENTO*.',
 'Para saber mais sobre a área atual, digite *INFORMAÇÕES*.'
 ].join('\n');
 return response(dep.menu||globalMenu,['Trocar serviço','Iniciar atendimento','Informações','Falar com uma pessoa']);
}
