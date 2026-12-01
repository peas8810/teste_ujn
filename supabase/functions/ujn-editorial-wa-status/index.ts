const base = Deno.env.get('SUPABASE_URL') || '';
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const journals = new Set(['REMUNOM', 'RJNM', 'RSV', 'JIRRS', 'NEXUS']);
const submissionPattern = /^[1-9]\d{0,8}$/;
const stages: Record<number, string> = {1: 'Submissão', 3: 'Avaliação por pares', 4: 'Editoração', 5: 'Produção'};
const movements: Record<string, string> = {
  review_started: 'avaliação iniciada',
  review_round_started: 'nova rodada de avaliação',
  review_completed: 'parecer recebido pela equipe editorial',
  copyediting_started: 'editoração iniciada',
  production_started: 'produção iniciada',
  published: 'artigo publicado',
};
const output = (status: number, payload: object) => Response.json(payload, {status, headers: {'cache-control': 'no-store'}});

async function db(path: string, rpc = false) {
  const response = await fetch(base + '/rest/v1/' + path, {
    method: rpc ? 'POST' : 'GET',
    headers: {apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json'},
    body: rpc ? '{}' : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(2200),
  });
  if (!response.ok) throw Error('editorial_lookup_unavailable');
  return await response.json();
}

async function authorized(request: Request) {
  const supplied = request.headers.get('x-ujn-editorial-bridge') || '';
  if (!/^[a-f0-9]{64}$/.test(supplied)) return false;
  const expected = await db('rpc/ujn_editorial_bridge_secret', true);
  if (typeof expected !== 'string' || expected.length !== supplied.length) return false;
  let difference = 0;
  for (let i = 0; i < supplied.length; i++) difference |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}

async function liveStatus(phone: string, journal: string, id: string) {
  const secret = await db('rpc/ujn_lab_internal_poll_secret', true);
  const response = await fetch(base + '/functions/v1/ujn-editorial-wa-poll', {
    method: 'POST',
    headers: {'content-type': 'application/json', 'x-ujn-editorial-internal': secret},
    body: JSON.stringify({action: 'lookup_verified', phone, journal, submission_id: id}),
    redirect: 'error',
    signal: AbortSignal.timeout(3500),
  });
  if (!response.ok) return null;
  const data = await response.json();
  if (!data.ok || data.journal !== journal || String(data.submission_id) !== id || !data.snapshot) return null;
  return {...data.snapshot, last_checked_at: data.checked_at};
}

Deno.serve(async request => {
  if (request.method !== 'POST' || request.headers.has('origin')) return output(403, {kind: 'forbidden'});
  if (!base || !key) return output(503, {kind: 'unavailable'});
  try {
    if (!await authorized(request)) return output(403, {kind: 'forbidden'});
    const {phone, journal, id} = await request.json();
    if (typeof phone !== 'string' || !/^\+[1-9]\d{7,14}$/.test(phone) ||
        (journal != null && !journals.has(journal)) || (id != null && (typeof id !== 'string' || !submissionPattern.test(id)))) {
      return output(422, {kind: 'invalid'});
    }
    const scope = (journal ? '&journal_code=eq.' + journal : '') + (id ? '&submission_id=eq.' + id : '');
    const rows = await db('ujn_editorial_wa_recipients?select=journal_code,submission_id&verified_at=not.is.null&revoked_at=is.null&phone_e164=eq.' +
      encodeURIComponent(phone) + scope + '&order=journal_code,submission_id&limit=50');
    const unique = new Map<string, {journal: string; id: string}>();
    for (const row of rows) {
      const article = {journal: row.journal_code, id: String(row.submission_id)};
      if (journals.has(article.journal) && submissionPattern.test(article.id)) unique.set(article.journal + ':' + article.id, article);
    }
    const articles = [...unique.values()];
    if (!articles.length) return output(200, {kind: 'unverified'});
    if (articles.length > 1) return output(200, {kind: 'choose', items: articles.slice(0, 20)});
    const [article] = articles;
    const filter = '&journal_code=eq.' + article.journal + '&submission_id=eq.' + article.id;
    const [[cached], events] = await Promise.all([
      db('ujn_editorial_wa_snapshot?select=stage_id,date_published,last_checked_at&limit=1' + filter),
      db('ujn_editorial_wa_events?select=event_type,occurred_at&source=eq.ojs_poll&order=occurred_at.desc&limit=1&event_type=in.(' + Object.keys(movements).join(',') + ')' + filter).catch(() => []),
    ]);
    const age = Date.now() - Date.parse(cached?.last_checked_at);
    const snapshot = age >= 0 && age < 30 * 60 * 1000 ? cached : await liveStatus(phone, article.journal, article.id);
    const stage = snapshot?.date_published ? 'Publicado' : stages[snapshot?.stage_id];
    if (!stage || !Number.isFinite(Date.parse(snapshot?.last_checked_at))) return output(503, {kind: 'unavailable'});
    const event = events[0];
    return output(200, {
      kind: 'status', ...article, stage, checkedAt: snapshot.last_checked_at,
      movement: movements[event?.event_type] || null, movementAt: event?.occurred_at || null,
    });
  } catch {
    return output(503, {kind: 'unavailable'});
  }
});
