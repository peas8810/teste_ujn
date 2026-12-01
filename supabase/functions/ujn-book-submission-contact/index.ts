const api = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const encoder = new TextEncoder();

function reply(status: number, ok = false) {
  return Response.json({ ok }, { status, headers: { "Cache-Control": "no-store" } });
}

async function authorized(candidate: string | null) {
  if (!candidate || !/^[a-f0-9]{64}$/.test(candidate)) return false;
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(candidate));
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const response = await fetch(api + "/rest/v1/ujn_book_submission_intake_key?select=singleton&sha256=eq." + hash, {
    headers: { apikey: serviceKey!, authorization: "Bearer " + serviceKey },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Intake authorization is unavailable");
  return (await response.json()).length === 1;
}

Deno.serve(async request => {
  if (request.method !== "POST") return reply(405);
  if (!api || !serviceKey) return reply(503);
  try {
    if (!await authorized(request.headers.get("x-ujn-book-token"))) return reply(401);
  } catch {
    return reply(503);
  }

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

  const accepted = data.accepted_at;
  if (accepted != null && (typeof accepted !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(accepted) || !Number.isFinite(Date.parse(accepted)) || Date.parse(accepted) < Date.parse(received_at))) return reply(400);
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
    if (!response.ok) return reply(502);
    if (accepted != null) {
      const updated = await fetch(api + "/rest/v1/ujn_book_submission_contacts?protocol=eq." + protocol + "&accepted_at=is.null", {
        method: "PATCH",
        headers: { apikey: serviceKey, authorization: "Bearer " + serviceKey, "content-type": "application/json" },
        body: JSON.stringify({accepted_at: accepted}),
        signal: AbortSignal.timeout(8000),
      });
      if (!updated.ok) return reply(502);
    }
    return reply(200, true);
  } catch {
    return reply(502);
  }
});
