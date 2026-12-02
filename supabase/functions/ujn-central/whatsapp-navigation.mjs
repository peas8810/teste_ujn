const actions = {
  mine: {description: 'Veja os artigos vinculados a este WhatsApp e consulte o andamento.', title: 'Meus artigos', command: 'MEUS ARTIGOS'},
  yes: {title: 'Sim', command: 'SIM'},
  again: {title: 'Ainda tenho dúvida', command: 'AINDA TENHO DÚVIDA'},
  articles: {title: 'Artigos e revistas', group: 'articles'},
  certificates: {title: 'Certificados/Livros', group: 'certificates'},
  service1: {description: 'Busque artigos nas cinco revistas e consulte declarações e normas.', title: '1. Revistas', command: '1', sector: true},
  service2: {description: 'Consulte certificados, pedidos, documentos e pagamentos.', title: '2. Academy', command: '2', sector: true},
  service3: {description: 'Acesse o apoio à escrita e à revisão científica.', title: '3. ArticleGenius', command: '3', sector: true},
  service4: {description: 'Envie um novo manuscrito pelo ArticleRun.', title: '4. Submeter artigo', command: '4', sector: true},
  service5: {title: 'Informações e ajuda', command: '5', sector: true},
  service6: {description: 'Veja o catálogo e envie uma proposta de livro ou e-book.', title: '6. Editora — Livros', command: '6', sector: true},
  service7: {description: 'Analise a similaridade de um texto e consulte seu relatório.', title: '7. PlagIA', command: '7', sector: true},
  menu: {title: 'Voltar ao início', command: 'MENU'},
  remunom: {title: 'REMUNOM', command: 'REMUNOM', editorial: true},
  jirrs: {title: 'JIRRS', command: 'JIRRS', editorial: true},
  nexus: {title: 'NEXUS', command: 'NEXUS', editorial: true},
  rsv: {title: 'RSV', command: 'RSV', editorial: true},
  rjnm: {title: 'RJNM', command: 'RJNM', editorial: true},
  search: {title: 'Buscar artigo', command: 'STATUS', editorial: true},
  newSearch: {title: 'Nova busca', command: 'STATUS', editorial: true},
  declarations: {title: 'Declarações', command: 'DECLARAÇÃO', editorial: true},
  moreOptions: {title: 'Mais opções', command: 'MAIS OPÇÕES', editorial: true},
  submit: {title: 'Submeter artigo', command: 'SUBMETER', editorial: true},
  rules: {title: 'Normas da revista', command: 'NORMAS', editorial: true},
  journals: {title: 'Trocar revista', command: 'REVISTAS', editorial: true},
  ask: {title: 'Digite sua dúvida', command: '5', sector: true},
  askAgain: {title: 'Outra dúvida', command: '5', sector: true},
  human: {title: 'Falar com a equipe', command: 'FALAR COM A EQUIPE'},
  moreResults: {title: 'Ver mais', command: 'MAIS', editorial: true},
};

export const homeMenu = `*Central de Atendimento da Editora UJN*
Como podemos ajudar? Escolha uma área abaixo.

*Artigos e revistas*
Acompanhe seus artigos, consulte normas e declarações (1), revise um texto no ArticleGenius (3) ou envie um manuscrito pelo ArticleRun (4).

*Certificados/Livros*
Consulte certificados e pedidos no Academy (2), publique um livro pela Editora UJN (6) ou verifique a similaridade de um texto no PlagIA (7).

*Informações e ajuda*
Escreva sua dúvida para a IA ou peça atendimento da equipe (5).

Você também pode digitar o número do serviço. Para voltar ao início, digite MENU.`;

export const menuGroups = {
  articles: '*Artigos e revistas*\n\nMeus artigos — acompanhe os manuscritos vinculados a este WhatsApp.\n1. Revistas — busque artigos, declarações e normas.\n3. ArticleGenius — escrita e revisão científica.\n4. ArticleRun — envie um novo manuscrito.\n\nToque em Ver opções ou digite MEUS ARTIGOS ou o número do serviço.',
  certificates: '*Certificados e Livros*\n\n2. Academy — certificados, pedidos, documentos e pagamentos.\n6. Editora UJN — catálogo e propostas de livros e e-books.\n7. PlagIA — análise de similaridade e relatórios.\n\nToque em Ver opções ou digite o número do serviço.',
};

const navigation = {
  myArticlesEnd: {items:['mine','menu']},
  journalPage: {items: ['newSearch','journals','menu']},
  returnHome: {items: ['menu']},
  home: {items: ['articles', 'certificates', 'service5']},
  articles: {items: ['mine', 'service1', 'service3', 'service4', 'menu'], list: 'Ver opções'},
  certificates: {items: ['service2', 'service6', 'service7', 'menu'], list: 'Ver opções'},
  journals: {items: ['mine', 'remunom', 'jirrs', 'nexus', 'rsv', 'rjnm', 'menu'], list: 'Escolher revista'},
  journal: {items: ['search', 'declarations', 'moreOptions']},
  journalOptions: {items: ['mine', 'submit', 'rules', 'journals', 'ask', 'human', 'menu'], list: 'Ver opções'},
  search: {items: ['journals', 'ask', 'human']},
  supportAnswer: {items: ['askAgain', 'human', 'menu']},
  result: {items: ['newSearch', 'journals', 'menu']},
  resultMore: {items: ['moreResults', 'newSearch', 'journals']},
};

const prefix = 'ujn_nav:';

export function navigationSelection(message) {
  if (message.type !== 'interactive') return null;
  const choice = message.interactive?.button_reply || message.interactive?.list_reply;
  if (typeof choice?.id !== 'string' || !choice.id.startsWith(prefix)) return null;
  const key = choice.id.slice(prefix.length);
  const feedback = /^(yes|again):([a-f0-9]{64})$/.exec(key);
  if (feedback) return {...actions[feedback[1]], feedbackEvent: 'ujnwa:' + feedback[2]};
  const article = /^(article|next):(REMUNOM|RSV|RJNM|JIRRS|NEXUS):([1-9]\d{0,8})$/.exec(key);
  if (article) return {command:(article[1]==='next'?'MAIS ARTIGOS ':'MEU ARTIGO ')+article[2]+' #'+article[3]};
  return Object.hasOwn(actions, key) ? actions[key] : null;
}

export function interactiveNavigation(name, text) {
  if (name?.kind==='articles' && name.rows?.length && text.length<=1024) {
    return {type:'interactive',interactive:{type:'list',body:{text},action:{button:'Ver meus artigos',sections:[{rows:name.rows}]}}};
  }
  if (name?.kind==='feedback' && /^ujnwa:[a-f0-9]{64}$/.test(name.event) && text.length<=1024) {
    const buttons=['yes','again','menu'].map(key=>({type:'reply',reply:{id:prefix+key+(key==='menu'?'':':'+name.event.slice(6)),title:actions[key].title}}));
    return {type:'interactive',interactive:{type:'button',body:{text},action:{buttons}}};
  }
  if (typeof name!=='string' || !Object.hasOwn(navigation, name) || !text.trim() || text.length > 1024) return null;
  const {items, list} = navigation[name];
  const options = items.map(key => ({id: prefix + key, title: actions[key].title, ...(list && actions[key].description ? {description: actions[key].description} : {})}));
  const action = list
    ? {button: list, sections: [{rows: options}]}
    : {buttons: options.map(reply => ({type: 'reply', reply}))};
  const footer = name !== 'home' && !items.includes('menu')
    ? {footer: {text: 'Para voltar ao início, digite MENU.'}} : {};
  return {type: 'interactive', interactive: {...footer, type: list ? 'list' : 'button', body: {text}, action}};
}

export async function sendNavigationMessage(send, record, text, name, interactiveText = text) {
  const hint = '\n\nPara voltar ao início, digite MENU.';
  const fallback = name && name !== 'home' && !/digite [*]?menu/i.test(text) && text.length + hint.length <= 4096 ? text + hint : text;
  const plain = {type: 'text', text: {body: fallback.slice(0, 4096), preview_url: false}};
  const compact = interactiveNavigation(name, interactiveText);
  const response = compact ? await send(compact) : await send(plain);
  // A rejected request can be retried as text. A transport failure may already have sent a message.
  const accepted = compact && response.status === 400 ? await send(plain) : response;
  const data = await record(accepted);
  if (!compact) {
    const controls = interactiveNavigation(name, name?.kind==='feedback'?'Resolveu sua dúvida?':'O que você quer fazer agora?');
    // The full response is already stored with its Meta ID. The optional controls cannot duplicate it.
    if (controls) await send(controls).then(r => r.body?.cancel()).catch(() => {});
  }
  return data;
}
