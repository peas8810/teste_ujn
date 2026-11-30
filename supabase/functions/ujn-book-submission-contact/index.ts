const api = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const intakeToken = Deno.env.get("UJN_BOOK_SUBMISSION_TOKEN");
const encoder = new TextEncoder();

function reply(status: number, ok = false) {
  return Response.json({ ok }, { status, headers: { "Cache-Control": "no-store" } });
}

async function authorized(candidate: string | null) {
  if (!candidate || !intakeToken || candidate.length !== intakeToken.length) return false;
  const [expected, actual] = await Promise.all(
    [intakeToken, candidate].map(value => crypto.subtle.digest("SHA-256", encoder.encode(value))),
  );
  const actualBytes = new Uint8Array(actual);
  return new Uint8Array(expected).reduce((diff, byte, index) => diff | (byte ^ actualBytes[index]), 0) === 0;
}

Deno.serve(async request => {
  if (request.method !== "POST") return reply(405);
  if (!api || !serviceKey || !intakeToken || intakeToken.length < 32) return reply(503);
  if (!await authorized(request.headers.get("x-ujn-book-token"))) return reply(401);

  const raw = await request.text().catch(() => "");
  if (!raw || raw.length > 4096) return reply(400);
  const data = await new Response(raw).json().catch(() => null);
  if (!data || typeof data !== "object") return reply(400);
  const { protocol, received_at, author_name, book_title, whatsapp } = data;
  if (
    typeof protocol !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(protocol) ||
    typeof received_at !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(received_at) ||
    !Number.isFinite(Date.parse(received_at)) ||
    typeof author_name !== "string" || !author_name.trim() || author_name.length > 150 ||
    typeof book_title !== "string" || !book_title.trim() || book_title.length > 250 ||
    typeof whatsapp !== "string" || !/^\+[1-9][0-9]{7,14}$/.test(whatsapp) ||
    (whatsapp.startsWith("+55") && !/^\+55[1-9][0-9]{9,10}$/.test(whatsapp))
  ) return reply(400);

  try {
    const response = await fetch(api + "/rest/v1/ujn_book_submission_contacts?on_conflict=protocol", {
      method: "POST",
      headers: {
        apikey: serviceKey,
        authorization: "Bearer " + serviceKey,
        "content-type": "application/json",
        prefer: "resolution=ignore-duplicates,return=minimal",
      },
      body: JSON.stringify({ protocol, received_at, author_name, book_title, whatsapp }),
      signal: AbortSignal.timeout(8000),
    });
    return response.ok ? reply(200, true) : reply(502);
  } catch {
    return reply(502);
  }
});
