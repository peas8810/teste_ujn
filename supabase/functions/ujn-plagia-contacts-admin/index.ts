const operationalCentral = 'https://jufnkfyvqgkrxsbctqqk.supabase.co/functions/v1/ujn-central';
const brainOrigin = 'https://peas8810.github.io';
const databaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

Deno.serve(async (request) => {
  const headers = {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    'access-control-allow-origin': brainOrigin,
    'access-control-allow-methods': 'GET, OPTIONS',
    'access-control-allow-headers': 'authorization, x-ujn-public-key',
    'vary': 'Origin',
  };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'GET') return reply({ error: 'method' }, 405);

  const authorization = request.headers.get('authorization') || '';
  const apiKey = request.headers.get('x-ujn-public-key') || '';
  if (!/^Bearer [A-Za-z0-9_.-]{1,8192}$/.test(authorization) || !/^[A-Za-z0-9_.-]{1,2048}$/.test(apiKey)) {
    return reply({ error: 'unauthorized' }, 401);
  }
  const offset = new URL(request.url).searchParams.get('offset') || '0';
  if (!/^\d{1,9}$/.test(offset)) return reply({ error: 'invalid_offset' }, 422);
  try {
    const access = await fetch(operationalCentral, {
      method: 'POST',
      headers: { authorization, apikey: apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'bootstrap' }),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (access.status === 401 || access.status === 403) return reply({ error: 'unauthorized' }, 401);
    if (!access.ok) return reply({ error: 'unavailable' }, 503);
    const grant=await access.json();
    const exact=new URL(request.url).searchParams.has('phone');
    if (grant.superuser!==true && !(exact && grant.allowed?.includes('plagia'))) return reply({ error:'admin_required' },403);

    const params = new URLSearchParams({
      select: 'email,phone_e164,updated_at',
      order: 'updated_at.desc,plagia_user_id.desc',
      offset,
      limit: '51',
    });
    const phone = new URL(request.url).searchParams.get('phone');
    if (phone !== null) {
      if (!/^\+[1-9]\d{7,14}$/.test(phone)) return reply({error:'invalid_phone'},422);
      params.set('select','phone_e164');
      params.set('phone_e164','eq.'+phone);
      params.set('limit','1');
    }
    const result = await fetch(databaseUrl + '/rest/v1/ujn_plagia_contacts?' + params, {
      headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!result.ok) return reply({ error: 'unavailable' }, 503);
    const rows = await result.json();
    return reply({ contacts: rows.slice(0, 50), has_more: rows.length > 50 });
  } catch {
    return reply({ error: 'unavailable' }, 503);
  }
});
