const journals = {
  REMUNOM: {
    fees: 'https://remunom.ojsbr.com/multidisciplinar/pt_BR/tc',
    cost: 'Na REMUNOM, para autores com afiliação no Brasil, o APC é de R$ 550 por artigo aceito com até 8 autores. Do 9º ao 14º autor, o adicional é de R$ 60 por autor. A cobrança ocorre após o aceite formal.',
    review: 'A REMUNOM faz triagem inicial e avaliação duplo-cega com pelo menos dois revisores independentes. A data da decisão depende do andamento de cada manuscrito.',
    reviewUrl: 'https://remunom.ojsbr.com/multidisciplinar/pt_BR/prp',
  },
  RJNM: {
    fees: 'https://jrnm.ojsbr.com/juridica/pt_BR/tx',
    cost: 'A política da RJNM informa APC de R$ 200 por artigo aceito.',
    review: 'A RJNM busca fazer a triagem inicial em cerca de três dias úteis. A avaliação por pares é uma etapa posterior e tem duração variável.',
    reviewUrl: 'https://jrnm.ojsbr.com/juridica/pt_BR/tx',
  },
  RSV: { fees: 'https://rsv.ojsbr.com/rsv/pt_BR/tx' },
  JIRRS: {
    fees: 'https://jirrs.org.uk/jirrs/apc_final',
    cost: 'A JIRRS informa APC de R$ 380 (£ 57) por manuscrito formalmente aceito, sem cobrança para submissão ou avaliação por pares.',
  },
  NEXUS: { fees: 'https://nexussr.org.uk/nexussr' },
};

const submissionUrl = 'https://www.articlerun.org/submeter';
const human = 'Falar com uma pessoa';

function normalize(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}

export function editorialQuestion(text, pendingStatus = false) {
  const t = normalize(text);
  const journal = t.match(/\b(remunom|rjnm|rsv|jirrs|nexus)\b/)?.[1].toUpperCase();
  const id = t.match(/(?:#\s*|\b(?:artigo|manuscrito|submissao|protocolo|id)\s*(?:n[°ºo.]?\s*)?[:#-]?\s*)([1-9]\d{0,8})\b/)?.[1]
    || (pendingStatus ? t.match(/^([1-9]\d{0,8})$/)?.[1] : undefined);
  const existing = /\b(?:meu|minha|este|esta|esse|essa)\s+(?:artigo|manuscrito|submissao)\b/.test(t);
  let intent;
  if (!journal && /\b(?:academy|plag\s?ia|livros?|e-?books?)\b/.test(t)) return { intent, journal, id, existing };
  if (/\b(?:falar com (?:uma pessoa|a equipe|um atendente)|atendimento humano|quero um atendente)\b/.test(t)) intent = 'human';
  else if (/\b(?:nota fiscal|reembolso|cobranca indevida|comprovante|paguei|(?:meu|minha) (?:pagamento|cobranca)|retirar (?:o |meu )?artigo|cancelar (?:a |minha )?submissao|(?:alterar|incluir|trocar|adicionar) (?:um |os )?(?:autor|autores)|versao corrigida)\b/.test(t)) intent = 'sensitive';
  else if (/\b(?:quanto custa|qual (?:e )?o valor|taxas?|custeio|apc|preco)\b/.test(t) && !id && !existing) intent = 'fees';
  else if (!existing && !id && /\b(?:qual (?:e )?o prazo|em quanto tempo|quantos dias|quanto tempo|prazo)\b/.test(t) && /\b(?:avaliacao|analise|triagem|publicacao|primeira decisao|parecer|aceite)\b/.test(t)) intent = 'review';
  else if (id || (pendingStatus && journal && t === journal.toLowerCase()) || /^(?:status|andamento|acompanhar|meu artigo|movimentacoes?)$/.test(t) || /\b(?:status|andamento|situacao)\b/.test(t) || existing && /\b(?:acompanhar|consultar|avaliacao|aceito|parecer|publicad[oa]|sai|prazo|demora)\b/.test(t)) intent = 'status';
  else if (/\b(?:como (?:submet[eo]r?|envi[oa]r?|public[oa]r?)|quero (?:submeter|publicar|enviar)|onde (?:submet[eo]r?|envi[oa]r?)|submeter um artigo|nova submissao)\b/.test(t) && !/\b(?:livro|ebook|e-book)\b/.test(t)) intent = 'submission';
  else if (/\b(?:certificado|declaracao)\b/.test(t) && /\b(?:artigo|revista|autor|avaliador|emito|emitir)\b/.test(t)) intent = 'documents';
  else if (/\bdoi\b/.test(t) && !/10\.\d{4,9}\//.test(t)) intent = 'doi';
  return { intent, journal, id, existing };
}

export async function editorialTurn(state, text, lookup, magazines) {
  const { intent, journal, id } = editorialQuestion(text, state.editorialStatusPending === true);
  const code = journal || (Object.hasOwn(journals, state.journal) ? state.journal : undefined);
  const answer = (text, choices = [human], extra = {}) => ({
    state, text, choices, links: [], handoff: false, source: 'editorial_self_service', intent, ...extra,
  });
  if (!intent && !/^resolvido[.!]?$/.test(normalize(text))) return null;
  if (!intent) {
    if (!state.editorialCanConfirmResolution) return null;
    delete state.editorialCanConfirmResolution;
    return answer('Obrigado por confirmar. Se surgir outra dúvida, escreva por aqui.', [], {intent:'resolution', auditResult:'customer_confirmed'});
  }
  delete state.editorialCanConfirmResolution;
  if (journal && intent !== 'human') state.journal = journal;
  const useful = (text, choices, extra) => {
    state.editorialCanConfirmResolution = true;
    return answer(text, [...choices, 'Resolvido'], { auditResult:'useful_answer', ...extra });
  };
  const link = (label, url) => url ? [{ label, url }] : [];
  const clearPending = () => { delete state.editorialStatusPending; delete state.editorialStatusJournal; };
  if (intent === 'human' || intent === 'sensitive') {
    clearPending();
    return answer('Encaminhei sua mensagem à equipe. Ela poderá consultar o que você já informou nesta conversa.', [], { handoff: true, source: 'editorial_handoff', journal: code, submissionId: id, auditResult:'handoff' });
  }
  if (intent !== 'status') delete state.editorialPolicyPending;
  if (intent === 'fees' || intent === 'review') {
    clearPending();
    if (!code) {
      state.editorialPolicyPending = intent;
      return answer(intent === 'fees' ? 'De qual revista você quer saber o custeio?' : 'De qual revista você quer saber o prazo de avaliação?', Object.keys(journals), {auditResult:'needs_clarification'});
    }
    const policy = journals[code];
    if (intent === 'fees') {
      return useful(policy.cost || 'Confira o valor aplicável ao seu caso na política de custeio de ' + code + '.', [human], { links: link('Política oficial de custeio', policy.fees) });
    }
    return useful(policy.review || 'O prazo depende da etapa e do andamento editorial de ' + code + '. Para verificar onde está uma submissão, escreva ANDAMENTO.', ['ANDAMENTO', human], { links: link('Política editorial', policy.reviewUrl || magazines[code]?.url) });
  }
  if (intent === 'submission') {
    clearPending();
    return useful('Envie o manuscrito pelo ArticleRun. Escolha a revista, preencha os dados de autoria e anexe o arquivo. Depois, guarde o número da submissão para acompanhar o artigo.', [human], { links: link('Submeter no ArticleRun', submissionUrl) });
  }
  if (intent === 'documents') {
    clearPending();
    if (!code) {
      state.editorialPolicyPending = intent;
      return answer('De qual revista é o artigo ou a avaliação para a qual você precisa da declaração?', Object.keys(journals), {auditResult:'needs_clarification'});
    }
    return useful('Abra a página de declarações de ' + code + ' e pesquise pelo artigo. O acesso ao documento depende da disponibilidade na página.', [human], { links: link('Consultar declarações', magazines[code]?.consult) });
  }
  if (intent === 'doi') {
    clearPending();
    return useful('O DOI de um artigo publicado aparece na página do artigo no site da revista. Se você informar a revista e o título ou o DOI, posso ajudar a localizar a página. Para acompanhar uma submissão, escreva ANDAMENTO.', ['ANDAMENTO', human], { links: link('Site da revista', magazines[code]?.url) });
  }

  state.editorialStatusPending = true;
  // Use a journal explicitly supplied for this lookup or in the preceding clarification.
  const requestedJournal = journal || state.editorialStatusJournal;
  state.editorialStatusJournal = requestedJournal || null;
  let result;
  try { result = await lookup(requestedJournal, id); } catch { result = { kind: 'unavailable' }; }
  if (result.kind === 'choose') {
    const list = result.items.map(item => item.journal + ' #' + item.id);
    return answer('Qual artigo você quer consultar?\n' + list.join('\n') + '\n\nResponda com a revista e o número, como ' + list[0] + '.', [...list.slice(0, 3), human], { auditResult:'choose_article' });
  }
  if (result.kind === 'unverified') {
    return answer('Só posso mostrar o andamento de artigos com vínculo confirmado neste WhatsApp. Você pode ativar o acompanhamento pelo formulário ou pedir ajuda à equipe.', [human], { links: link('Ativar acompanhamento editorial', 'https://peas8810.github.io/teste_ujn/ativar/'), auditResult:'verification_required' });
  }
  if (result.kind !== 'status') {
    return answer('Não consegui confirmar o andamento no OJS agora. Você pode digitar ANDAMENTO para tentar novamente ou falar com a equipe.', ['ANDAMENTO', human], {auditResult:'lookup_unavailable'});
  }
  clearPending();
  delete state.editorialPolicyPending;
  const checked = new Date(result.checkedAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const movement = result.movement && Number.isFinite(Date.parse(result.movementAt))
    ? '\nÚltima movimentação registrada: ' + result.movement + ' (' + new Date(result.movementAt).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) + ').' : '';
  return useful(result.journal + ' #' + result.id + ' — ' + result.stage + '.' + movement + '\nÚltima consulta confirmada no OJS: ' + checked + ' (horário de Brasília).', [human], { journal: result.journal, submissionId: result.id, auditResult:'confirmed' });
}

export function pendingPolicyQuestion(intent, journal) {
  const topics = { fees: 'Qual o valor da taxa', review: 'Qual o prazo de avaliação', documents: 'Como emitir declaração do artigo' };
  return topics[intent] ? topics[intent] + ' ' + journal : null;
}
