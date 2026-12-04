CREATE OR REPLACE FUNCTION public.ujn_care_queue_context(p_ids uuid[])
 RETURNS TABLE(conversation_id uuid, last_sender text, last_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
select c.id,m.sender,m.created_at from public.ujn_conversations c
cross join lateral (select sender,created_at from public.ujn_messages where conversation_id=c.id and sender in ('CUSTOMER','AGENT') order by created_at desc,id desc limit 1) m
where c.id=any(p_ids) and auth.uid() is not null and public.ujn_access(auth.uid(),c.service_id)
$function$;
revoke all on function public.ujn_care_queue_context(uuid[]) from public,anon;
grant execute on function public.ujn_care_queue_context(uuid[]) to authenticated;

CREATE OR REPLACE FUNCTION public.ujn_service_notice_feed(p_phone text DEFAULT NULL::text, p_service text DEFAULT NULL::text, p_offset integer DEFAULT 0)
 RETURNS TABLE(service text, reference text, phone text, body text, recorded_at timestamp with time zone, status text, status_at timestamp with time zone, reconstructed boolean, provider_id text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
with notices as (
select 'plagia' as service,report_id::text as reference,phone,body,coalesce(accepted_at,occurred_at) as recorded_at,state,read_at,delivered_at,sent_at,failed_at,historical_inferred as reconstructed,provider_id from public.ujn_plagia_notice_history
union all select 'editora',coalesce(public_protocol,code)::text,phone,'Cotação · '||event_kind,coalesce(accepted_at,updated_at),state,read_at,delivered_at,sent_at,failed_at,false,provider_id from public.ujn_quote_notice_deliveries
union all select 'editora',d.protocol::text,c.whatsapp,'Proposta de livro · '||d.event_kind,d.created_at,d.state,null,null,null,null,false,d.provider_id from public.ujn_book_notice_deliveries d left join public.ujn_book_submission_contacts c using(protocol)
union all select 'academy',request_id::text,recipient,'Academy · '||kind,created_at,case when provider_id is not null then 'ACCEPTED' else status end,null,null,null,null,false,provider_id from public.academy_notification_outbox where upper(channel)='WHATSAPP'
union all select 'academy',draft_id::text,null,'Lembrete de solicitação Academy',created_at,state,null,null,null,null,false,provider_message_id from public.ujn_academy_reminder_deliveries
union all select service,id::text,phone,'Abertura de atendimento',created_at,state,null,null,null,null,false,provider_id from public.ujn_operator_invites where service in ('academy','plagia','editora')
)
select service,reference,phone,body,recorded_at,case when read_at is not null then 'Lida' when delivered_at is not null then 'Entregue' when failed_at is not null or state='FAILED' then 'Falha' when sent_at is not null then 'Enviada' when state='ACCEPTED' then 'Aceita pela Meta' else state end,coalesce(read_at,delivered_at,failed_at,sent_at,recorded_at),reconstructed,provider_id from notices where auth.uid() is not null and public.ujn_access(auth.uid(),service) and (p_service is null or service=p_service) and (p_phone is null or regexp_replace(phone,'[^0-9]','','g')=regexp_replace(p_phone,'[^0-9]','','g')) order by recorded_at desc nulls last,provider_id,reference,body limit 100 offset greatest(0,p_offset)
$function$;
revoke all on function public.ujn_service_notice_feed(text,text,integer) from public,anon;
grant execute on function public.ujn_service_notice_feed(text,text,integer) to authenticated;