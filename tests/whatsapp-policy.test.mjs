import test from 'node:test';
import assert from 'node:assert/strict';
import { policyTopic, journalSources } from '../supabase/functions/ujn-wa-ai-agent-v1/journals.mjs';

test('orientações gerais e solicitações individuais seguem fluxos diferentes',()=>{
  assert.ok(policyTopic('Quanto custa publicar na REMUNOM?'));
  assert.ok(policyTopic('Quais margens devo usar na RSV?'));
  assert.equal(policyTopic('Paguei a taxa do meu artigo, podem confirmar?'),null);
  assert.equal(policyTopic('Quero reembolso da taxa'),null);
});

test('consulta somente a política da revista indicada',async t=>{
  const urls=[];
  t.mock.method(globalThis,'fetch',async target=>{
    urls.push(String(target));
    const html=urls.length===1?'<a href="/rsv/taxas">Taxas e custeios</a><a href="https://example.com/rsv/taxas">Taxas</a>':
      '<main><p>A taxa é definida na política de custeio publicada pela revista e suas condições devem ser consultadas pelos autores.</p></main>';
    return new Response(html,{headers:{'content-type':'text/html'}});
  });
  const docs=await journalSources('RSV',policyTopic('Qual a taxa?'),'Qual a taxa?');
  assert.deepEqual(urls,['https://rsv.ojsbr.com/rsv','https://rsv.ojsbr.com/rsv/taxas']);
  assert.match(docs[0].blocks[0],/taxa/);
});
