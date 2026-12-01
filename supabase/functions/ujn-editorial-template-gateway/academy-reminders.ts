const TEMPLATE = "ujn_academy_retomar_solicitacao_ptbr";
const LOCALE = "pt_BR";
const PORTAL = "https://www.protocolo.me/academy/portal/";
const BODY = "Você tem uma solicitação salva como rascunho no Protocolo Academy. Para revisar e concluir o envio, acesse o Portal do Aluno: " + PORTAL;

type Rest = (path: string, method?: string, body?: unknown) => Promise<any>;
type Channel = { graph_version: string; phone_number_id: string; secrets: { token: string } };

export async function graphRequest(channel: Channel, path: string, body?: object, timeout = 7000) {
  const response = await fetch("https://graph.facebook.com/" + channel.graph_version + "/" + path, {
    method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(timeout),
    headers: {authorization: "Bearer " + channel.secrets.token, "content-type": "application/json"},
    body: body ? JSON.stringify(body) : undefined
  });
  return {ok: response.ok, data: await response.json().catch(() => ({}))};
}

export function academyReminderHandler(rest: Rest) {
  const rpc = (name: string, args = {}) => rest("rpc/" + name, "POST", args);
  const reply = (status: number, result: object) => Response.json(result, {status, headers: {"cache-control": "no-store"}});
  const validId = (value: unknown): value is string => typeof value === "string" && /^[0-9]{6,30}$/.test(value);
  const updateStatus = (state: string, waba?: string) => rest("ujn_academy_reminder_settings?id=eq.true", "PATCH", {
    template_state: state, checked_at: new Date().toISOString(), ...(waba ? {waba_id: waba} : {})
  });


  async function resolveWaba(channel: Channel, configured: unknown) {
    if (validId(configured)) return configured;
    const setting = [Deno.env.get("META_WHATSAPP_WABA_ID"), Deno.env.get("WHATSAPP_BUSINESS_ACCOUNT_ID")].find(validId);
    if (setting) return setting;
    const lookup = await graphRequest(channel, channel.phone_number_id + "?fields=whatsapp_business_account");
    const id = lookup.data?.whatsapp_business_account?.id;
    return lookup.ok && validId(id) ? id : undefined;
  }

  async function checkTemplate(channel: Channel, waba: string, mayCreate: boolean) {
    const query = new URLSearchParams({name: TEMPLATE, fields: "name,language,status,category,components", limit: "20"});
    const result = await graphRequest(channel, waba + "/message_templates?" + query);
    if (!result.ok) return "TEMPLATE_LOOKUP_FAILED";
    const template = (result.data?.data || []).find((item: any) => item.name === TEMPLATE && item.language === LOCALE);
    if (!template) {
      if (!mayCreate) return "TEMPLATE_SUBMITTED";
      const created = await graphRequest(channel, waba + "/message_templates", {
        name: TEMPLATE, language: LOCALE, category: "UTILITY",
        components: [{type: "BODY", text: BODY}]
      });
      return created.ok ? "TEMPLATE_SUBMITTED" : "TEMPLATE_SUBMISSION_FAILED";
    }
    if (template.status !== "APPROVED") return "TEMPLATE_" + String(template.status).replace(/[^A-Z_]/g, "").slice(0, 32);
    const components = template.components || [];
    return template.category === "UTILITY" && components.length === 1 &&
      components[0]?.type === "BODY" && components[0]?.text === BODY
      ? "APPROVED" : "TEMPLATE_CONTENT_MISMATCH";
  }

  async function deliver(channel: Channel, item: {draft_id: string; phone: string}) {
    let state = "UNKNOWN", messageId = null, code = null;
    try {
      const result = await graphRequest(channel, channel.phone_number_id + "/messages", {
        messaging_product: "whatsapp", to: item.phone, type: "template",
        template: {name: TEMPLATE, language: {code: LOCALE}}
      });
      const providerId = result.data?.messages?.[0]?.id;
      if (result.ok && typeof providerId === "string" && providerId.length >= 8) {
        state = "ACCEPTED";
        messageId = providerId;
      } else if (!result.ok && Number.isInteger(result.data?.error?.code)) {
        state = "REJECTED";
        code = result.data.error.code;
      }
    } catch {
      // The provider might have accepted the message. Keep the claim to prevent a second send.
    }
    await rest("ujn_academy_reminder_deliveries?draft_id=eq." + item.draft_id + "&state=eq.SENDING", "PATCH", {
      state, provider_message_id: messageId, provider_code: code, updated_at: new Date().toISOString()
    });
  }

  return async (req: Request) => {
    const supplied = req.headers.get("x-ujn-academy-scheduler") || "";
    if (!/^[a-f0-9]{64}$/.test(supplied)) return reply(403, {error: "invalid_auth"});
    try {
      const authorized = await rpc("ujn_consume_academy_reminder_invocation", {p_token: supplied});
      if (authorized !== true) return reply(403, {error: "invalid_auth"});
      const body = await req.json();
      if (body?.action !== "academy_draft_reminders") return reply(422, {error: "invalid_action"});

      const [settings] = await rest("ujn_academy_reminder_settings?id=eq.true&select=waba_id,template_state,checked_at");
      const [sender] = await rest("ujn_channels?select=id&enabled=eq.true&template_name=eq.ujn_editorial_update_ptbr&order=created_at.asc&limit=1");
      const channel = sender && await rpc("ujn_channel_config", {p_id: sender.id});
      if (!channel?.enabled || !validId(channel.phone_number_id) ||
          !/^v[0-9]+\.[0-9]+$/.test(channel.graph_version) || !channel.secrets?.token) {
        await updateStatus("CHANNEL_UNAVAILABLE");
        return reply(200, {state: "CHANNEL_UNAVAILABLE", processed: 0});
      }
      const waba = await resolveWaba(channel, settings.waba_id);
      let state = "WABA_ID_REQUIRED";
      if (waba) {
        const expectedSender = await graphRequest(channel, waba + "/phone_numbers?fields=id&limit=100");
        state = "WABA_CHANNEL_UNVERIFIED";
        if (expectedSender.ok && (expectedSender.data?.data || []).some((row: any) => String(row.id) === channel.phone_number_id)) {
          const recentlySubmitted = settings.template_state === "TEMPLATE_SUBMITTED" &&
            Date.now() - Date.parse(settings.checked_at) < 24 * 3600 * 1000;
          state = await checkTemplate(channel, waba, !recentlySubmitted);
        }
      }
      await updateStatus(state, state === "WABA_CHANNEL_UNVERIFIED" ? undefined : waba);
      if (state !== "APPROVED") return reply(200, {state, processed: 0});
      let processed = 0;
      while (processed < 3) {
        const [item] = await rpc("ujn_claim_academy_draft_notice");
        if (!item) break;
        await deliver(channel, item);
        processed++;
      }
      return reply(200, {state, processed});
    } catch {
      return reply(503, {error: "academy_reminder_unavailable"});
    }
  };
}
