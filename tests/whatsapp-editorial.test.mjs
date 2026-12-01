import assert from 'node:assert/strict';
import {test} from 'node:test';
import {editorialQuestion} from '../supabase/functions/ujn-central/editorial.mjs';
import {serviceTurn} from '../supabase/functions/ujn-central/engine.mjs';

function turn(text, state = {}, dependencies = {}) {
  return serviceTurn(
    {service_id: 'revistas', bot_state: state, flow_snapshot: {}},
    {text},
    {editorialStatus: async () => assert.fail('Unexpected status lookup'), ...dependencies}
  );
}

test('policy clarification keeps the question and provides an official answer', async () => {
  const ask = await turn('Qual o valor da taxa?');
  assert.match(ask.text, /De qual revista/);
  const fee = await turn('REMUNOM', ask.state);
  assert.match(fee.text, /550.*aceite formal/);
  assert.match(fee.links[0].url, /\/tc$/);
  assert.equal((await turn('Resolvido', fee.state)).auditResult, 'customer_confirmed');
  assert.match((await turn('Quanto tempo demora a avaliação na RJNM?')).text, /três dias úteis/);
  assert.match((await turn('Como posso submeter um artigo na REMUNOM?')).text, /ArticleRun/);
});

test('private article status requires selecting between verified manuscripts', async () => {
  const ask = await turn('Qual o andamento do meu artigo?', {}, {editorialStatus: async (journal, id) => {
    assert.equal(journal, undefined);
    assert.equal(id, undefined);
    return {kind: 'choose', items: [{journal: 'REMUNOM', id: '8626'}, {journal: 'REMUNOM', id: '8627'}]};
  }});
  assert.match(ask.text, /#8626[\s\S]*#8627/);
  const chosen = await turn('REMUNOM #8627', ask.state, {editorialStatus: async (journal, id) => {
    assert.equal(journal, 'REMUNOM');
    assert.equal(id, '8627');
    return {kind: 'status', journal, id, stage: 'Avaliação por pares', checkedAt: '2026-12-01T10:00:00Z', movement: 'parecer recebido pela equipe editorial', movementAt: '2026-11-30T12:00:00Z'};
  }});
  assert.match(chosen.text, /#8627.*Avaliação/);
  assert.match(chosen.text, /parecer recebido/);
  assert.doesNotMatch(chosen.text, /#8626/);
});

test('status distinguishes missing verification and unavailable OJS', async () => {
  const unverified = await turn('andamento', {}, {editorialStatus: async () => ({kind: 'unverified'})});
  assert.match(unverified.text, /vínculo confirmado/);
  assert.equal(unverified.handoff, false);
  const unavailable = await turn('andamento', {}, {editorialStatus: async () => ({kind: 'unavailable'})});
  assert.equal(unavailable.auditResult, 'lookup_unavailable');
  assert.equal(unavailable.handoff, false);
});

test('explicit transfer, sensitive requests and an unresolved clarification reach the team', async () => {
  assert.equal((await turn('Preciso falar com uma pessoa, por favor.')).handoff, true);
  assert.equal((await turn('Paguei o artigo #8627')).handoff, true);
  const unclear = await turn('Gostaria de uma ajuda diferente');
  assert.equal(unclear.handoff, false);
  assert.equal((await turn('É sobre uma demanda diferente', unclear.state)).handoff, true);
});

test('public search remains available in WhatsApp and web', async () => {
  const fromWhatsApp = await turn('consulta pública', {journal: 'REMUNOM'});
  assert.equal(fromWhatsApp.state.waiting_article_search, true);
  const web = await turn('REMUNOM', {}, {editorialStatus: undefined});
  assert.match(web.text, /STATUS — consultar por DOI/);
});

test('private status endpoint authenticates the bridge and scopes lookups to verified links', async () => {
  const originalFetch = globalThis.fetch;
  const originalDeno = globalThis.Deno;
  let handler;
  let requests = [];
  globalThis.Deno = {
    env: {get: (name) => name === 'SUPABASE_URL' ? 'https://db.invalid' : 'test-key'},
    serve: (fn) => { handler = fn; },
  };
  const bridge = 'a'.repeat(64);
  try {
    globalThis.fetch = async (url) => {
      const parsed = new URL(url);
      requests.push(parsed);
      const route = parsed.pathname.split('/').at(-1);
      if (route === 'ujn_editorial_bridge_secret') return Response.json(bridge);
      if (route === 'ujn_editorial_wa_recipients') {
        assert.equal(parsed.searchParams.get('phone_e164'), 'eq.+15550100001');
        assert.equal(parsed.searchParams.get('verified_at'), 'not.is.null');
        assert.equal(parsed.searchParams.get('revoked_at'), 'is.null');
        const requested = parsed.searchParams.get('submission_id');
        const articles = [8626, 8627].filter(id => !requested || requested === 'eq.' + id)
          .map(submission_id => ({journal_code: 'REMUNOM', submission_id}));
        return Response.json(articles);
      }
      if (route === 'ujn_editorial_wa_snapshot') {
        assert.equal(parsed.searchParams.get('submission_id'), 'eq.8627');
        return Response.json([{stage_id: 3, last_checked_at: new Date().toISOString()}]);
      }
      if (route === 'ujn_editorial_wa_events') return Response.json([]);
      assert.fail('Unexpected external request ' + route);
    };
    const {readFile} = await import('node:fs/promises');
    const {stripTypeScriptTypes} = await import('node:module');
    const file = new URL('../supabase/functions/ujn-editorial-wa-status/index.ts', import.meta.url);
    await import('data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(await readFile(file, 'utf8'))));
    const call = (body, secret = bridge) => handler(new Request('https://test.invalid', {
      method: 'POST', headers: {'content-type': 'application/json', 'x-ujn-editorial-bridge': secret},
      body: JSON.stringify({phone: '+15550100001', ...body}),
    }));
    assert.equal((await call({}, 'bad')).status, 403);
    assert.equal(requests.length, 0);
    assert.equal((await (await call({})).json()).kind, 'choose');
    assert.equal((await (await call({journal: 'REMUNOM', id: '8625'})).json()).kind, 'unverified');
    const confirmed = await (await call({journal: 'REMUNOM', id: '8627'})).json();
    assert.equal(confirmed.id, '8627');
    assert.equal(confirmed.stage, 'Avaliação por pares');
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.Deno = originalDeno;
  }
});

test('editorial routing leaves other services to the existing support flow', () => {
  for (const question of ['Quanto custa publicar meu livro?', 'Andamento do meu pedido do Academy', 'Como emitir o certificado do PlagIA?']) {
    assert.equal(editorialQuestion(question).intent, undefined);
  }
  assert.equal(editorialQuestion('Qual é o custeio na REMUNOM?').intent, 'fees');
});
