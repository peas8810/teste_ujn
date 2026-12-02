// Only verified, active bindings authorize a list row or a detail lookup.
const journals = new Set(['REMUNOM','RSV','RJNM','JIRRS','NEXUS']);
const key = r => r.journal_code + ':' + r.submission_id;
const valid = r => journals.has(r?.journal_code) && /^[1-9]\d{0,8}$/.test(String(r.submission_id));
export async function myArticles(phone, command, db, lookup) {
  const match=/^(MEU ARTIGO|MAIS ARTIGOS) (REMUNOM|RSV|RJNM|JIRRS|NEXUS) #([1-9]\d{0,8})$/i.exec(command);
  if (!match && !/^MEUS ARTIGOS$/i.test(command)) throw Error('invalid command');
  const detail=match?.[1].toUpperCase()==='MEU ARTIGO';
  const journal=match?.[2].toUpperCase(), id=Number(match?.[3]);
  let filter='&phone_e164=eq.'+encodeURIComponent(phone)+'&verified_at=not.is.null&revoked_at=is.null&journal_code=in.(REMUNOM,RSV,RJNM,JIRRS,NEXUS)';
  if(detail) filter+='&journal_code=eq.'+journal+'&submission_id=eq.'+id;
  else if(match) filter+='&or=(journal_code.gt.'+journal+',and(journal_code.eq.'+journal+',submission_id.gt.'+id+'))';
  const raw=await db('ujn_editorial_wa_recipients?select=journal_code,submission_id'+filter+'&order=journal_code.asc,submission_id.asc&limit='+(detail?1:9));
  const articles=[...new Map(raw.filter(valid).map(r=>[key(r),r])).values()].slice(0,8);
  if(!articles.length)return {answer:detail?'Não há vínculo ativo deste WhatsApp com esse manuscrito. Digite MEUS ARTIGOS para atualizar a lista.':match?'Fim da lista. Digite MEUS ARTIGOS para voltar à primeira página.':'Este WhatsApp ainda não tem artigos com vínculo confirmado. Para pesquisar pelo nome, título ou DOI, abra Artigos e revistas e escolha Revistas.'};
  const pairs=articles.map(r=>'and(journal_code.eq.'+r.journal_code+',submission_id.eq.'+r.submission_id+')').join(',');
  const catalog=await db('ujn_strategic_article_catalog?select=journal_code,submission_id,article_title&or=('+pairs+')').catch(()=>[]);
  const titles=new Map(catalog.filter(r=>r.article_title).map(r=>[key(r),r.article_title]));
  const rows=await Promise.all(articles.map(async r=>{
    const live=detail||!titles.has(key(r))?await lookup(r.journal_code,String(r.submission_id)).catch(()=>null):null;
    return {...r,title:String(live?.title||titles.get(key(r))||'Título indisponível').replace(/\s+/g,' ').slice(0,180),live};
  }));
  if(detail){
    const r=rows[0];
    const status=r.live?[r.live.status,r.live.stage].filter(Boolean).join(' · '):'Não consegui confirmar o andamento no OJS agora.';
    return {answer:'*'+journal+' › Meu artigo #'+id+'*\n'+r.title+'\n\n'+status+'\n\nDigite MEUS ARTIGOS para escolher outro.'};
  }
  const options=rows.map(r=>({id:'ujn_nav:article:'+key(r),title:r.journal_code+' #'+r.submission_id,description:r.title.slice(0,72)}));
  const last=rows.at(-1), more=raw.length===9;
  if(more)options.push({id:'ujn_nav:next:'+key(last),title:'Próxima página'});
  options.push({id:'ujn_nav:menu',title:'Voltar ao início'});
  return {answer:'*Artigos e revistas › Meus artigos*\n\n'+rows.map(r=>r.journal_code+' #'+r.submission_id+' — '+r.title).join('\n')+'\n\nEscolha na lista ou digite MEU ARTIGO seguido da revista e do #número.'+(more?' Para continuar, digite MAIS ARTIGOS '+last.journal_code+' #'+last.submission_id+'.':''),navigation:{kind:'articles',rows:options}};
}
