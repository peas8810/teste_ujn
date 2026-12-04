create or replace function public.ujn_service_notice_feed(p_phone text default null,p_service text default null,p_offset integer default 0)
returns table(service text, reference text, phone text, body text, recorded_at timestamptz, status text,status_at timestamptz,reconstructed boolean,provider_id text)
language sql stable security definer set search_path='' as $$
with notices as (
select 'plagia' as service,report_id::text as reference,phone,body,coalesce(accepted_at,occurred_at) as recorded_at,state,read_at,delivered_at,sent_at,failed_at,historical_inferred as reconstructed,provider_id from public.ujn_plagia_notice_history
union all select 'editora',coalesce(public_protocol,code)::text,phone,'Cotação · '||event_kind,coalesce(accepted_at,updated_at),state,read_at,delivered_at,sent_at,failed_at,false,provider_id from public.ujn_quote_notice_deliveries
union all select 'editora',d.protocol::text,c.whatsapp,'Proposta de livro · '||d.event_kind,d.created_at,d.state,null,null,null,null,false,d.provider_id from public.ujn_book_notice_deliveries d left join public.ujn_book_submission_contacts c using(protocol)
)
select service,reference,phone,body,recorded_at,case when read_at is not null then 'Lida' when delivered_at is not null then 'Entregue' when failed_at is not null or state='FAILED' then 'Falha' when sent_at is not null then 'Enviada' when state='ACCEPTED' then 'Aceita pela Meta' else state end,coalesce(read_at,delivered_at,failed_at,sent_at,recorded_at),reconstructed,provider_id from notices where auth.uid() is not null and public.ujn_access(auth.uid(),service) and (p_service is null or service=p_service) and (p_phone is null or regexp_replace(phone,'[^0-9]','','g')=regexp_replace(p_phone,'[^0-9]','','g')) order by recorded_at desc nulls last,provider_id,reference,body limit 100 offset greatest(0,p_offset)
$$;
revoke all on function public.ujn_service_notice_feed(text,text,integer) from public,anon;
grant execute on function public.ujn_service_notice_feed(text,text,integer) to authenticated;