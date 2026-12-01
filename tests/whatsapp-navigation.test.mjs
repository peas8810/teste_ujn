import assert from 'node:assert/strict';
import {test} from 'node:test';
import {serviceTurn} from '../supabase/functions/ujn-central/engine.mjs';
import {interactiveNavigation, menuGroups, navigationSelection, sendNavigationMessage} from '../supabase/functions/ujn-central/whatsapp-navigation.mjs';

const option = (id, kind = 'button_reply') =>
  navigationSelection({type:'interactive', interactive:{[kind]:{id:'ujn_nav:'+id, title:'unused'}}});

test('menu buttons and lists use stable IDs and fit the WhatsApp limits', () => {
  const home = interactiveNavigation('home', 'Serviços').interactive;
  assert.equal(home.action.buttons.length, 3);
  assert.ok(home.action.buttons.every(x => x.reply.title.length <= 20));
  assert.equal(option('certificates').group, 'certificates');
  assert.match(menuGroups.certificates, /Certificados e Livros/);
  assert.equal(option('service5').command, '5');
  assert.equal(option('service6','list_reply').command, '6');
  assert.equal(option('service7','list_reply').command, '7');
  const rows = interactiveNavigation('journals', 'Revistas').interactive.action.sections[0].rows;
  assert.equal(rows.length, 6);
  assert.ok(rows.every(x => x.title.length <= 24));
  assert.equal(option('rsv','list_reply').command, 'RSV');
  assert.equal(option('unknown','list_reply'), null);
  assert.equal(navigationSelection({type:'text',interactive:{button_reply:{id:'ujn_nav:service6'}}}), null);
});

test('buttons reuse the original editorial lookup and pagination', async () => {
  const context = {service_id:'revistas', flow_snapshot:{}};
  const items = ['1','2','3'].map(id => ({id,title:'Exemplo '+id,status:'PUBLICADO',links:[{label:'PDF',url:'https://example.com/'+id}]}));
  const dep = {publicSearch: async (journal, term) => {
    assert.equal(journal, 'REMUNOM');
    assert.equal(term, 'Emerson');
    return {items};
  }};
  const turn = (text, bot_state={}) => serviceTurn({...context,bot_state},{text},dep);
  assert.equal((await turn('REVISTAS')).whatsappNavigation,'journals');
  const journal = await turn(option('remunom','list_reply').command);
  assert.equal(journal.whatsappNavigation,'journal');
  const search = await turn(option('search').command,journal.state);
  assert.equal(search.whatsappNavigation,'search');
  assert.equal((await turn('ANDAMENTO',journal.state)).whatsappNavigation,'search');
  assert.equal((await turn(option('moreOptions').command,search.state)).whatsappNavigation,'journalOptions');
  const first = await turn('Emerson',search.state);
  assert.equal(first.whatsappNavigation,'resultMore');
  const next = await turn(option('moreResults').command,first.state);
  assert.equal(next.whatsappNavigation,'result');
  assert.match(next.text,/https:\/\/example.com\/3/);
  const restart = await turn(option('newSearch').command,next.state);
  assert.equal(restart.state.articleResultPages,undefined);
  assert.equal((await turn(option('journals').command,restart.state)).whatsappNavigation,'journals');
  assert.equal((await turn(option('human','list_reply').command,journal.state)).handoff,true);
});

test('long results remain intact and controls are sent after recording the main message', async () => {
  const calls = [];
  const text = 'Resultado detalhado '.repeat(100) + 'https://example.com/pdf';
  await sendNavigationMessage(async request => {
    calls.push(request);
    return new Response('{}');
  }, async () => { calls.push('recorded'); }, text, 'resultMore');
  assert.equal(calls[0].text.body,text+'\n\nPara voltar ao início, digite MENU.');
  assert.equal(calls[1],'recorded');
  assert.equal(calls[2].interactive.action.buttons[0].reply.title,'Ver mais');
});

test('when Meta rejects interactive options, text is the only fallback', async () => {
  const calls = [];
  await sendNavigationMessage(async request => {
    calls.push(request.type);
    return new Response('{}',{status:request.type==='interactive'?400:200});
  }, async response => { assert.equal(response.status,200); calls.push('recorded'); }, 'MENU de teste', 'home');
  assert.deepEqual(calls,['interactive','text','recorded']);
});

test('asking a question precedes human support and uses service five', async () => {
  const search = interactiveNavigation('search', 'Buscar artigo').interactive;
  const titles = search.action.buttons.map(x => x.reply.title);
  assert.deepEqual(titles, ['Trocar revista', 'Digite sua dúvida', 'Falar com a equipe']);
  const more = interactiveNavigation('journalOptions', 'Mais opções').interactive;
  assert.deepEqual(more.action.sections[0].rows.slice(-3, -1).map(x => x.title), ['Digite sua dúvida', 'Falar com a equipe']);
  assert.equal(option('ask', 'list_reply').command, '5');
  assert.equal(option('ask').sector, true);
  const entry = await serviceTurn({service_id:'suporte',flow_snapshot:{}},{text:'Informações'},{});
  assert.match(entry.text, /Digite sua dúvida/);
  assert.equal(entry.handoff,false);
  const answer = interactiveNavigation('supportAnswer', 'Informação encontrada').interactive;
  assert.deepEqual(answer.action.buttons.map(x => x.reply.title), ['Outra dúvida', 'Falar com a equipe', 'Voltar ao início']);
  assert.equal(option('askAgain').command,'5');
  assert.equal(option('human').command,'FALAR COM A EQUIPE');
  assert.equal(option('human').editorial,undefined);
});

test('each submenu offers a path home while preserving its shortcuts', () => {
  for (const name of ['articles','certificates','journals','journal','journalOptions','search','result','resultMore','supportAnswer','returnHome']) {
    const msg = interactiveNavigation(name,'Opções').interactive;
    const rows = msg.action.sections?.[0].rows || msg.action.buttons.map(x=>x.reply);
    assert.ok(rows.some(x=>x.id==='ujn_nav:menu') || msg.footer?.text.includes('MENU'), name);
  }
  assert.equal(option('menu').command, 'MENU');
});
