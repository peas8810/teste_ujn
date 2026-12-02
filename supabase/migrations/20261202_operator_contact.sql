create table public.ujn_operator_invites (
 id uuid primary key, phone text not null, service text not null check(service in ('academy','plagia','editora')),
 operator_id uuid not null, evidence text not null, created_at timestamptz not null default now(),
 state text not null default 'SENDING' check(state in ('SENDING','ACCEPTED','FAILED','UNKNOWN','ANSWERED')),
 provider_id text, conversation_id uuid references public.ujn_conversations(id)
);
alter table public.ujn_operator_invites enable row level security;
revoke all on public.ujn_operator_invites from public, anon, authenticated;
grant select,insert,update on public.ujn_operator_invites to service_role;
create index on public.ujn_operator_invites(phone,created_at desc);
create function public.ujn_reserve_operator_invite(p_id uuid,p_phone text,p_service text,p_operator uuid,p_evidence text)
returns boolean language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtext(p_phone));
 if exists(select 1 from public.ujn_operator_invites where id=p_id or
   (phone=p_phone and state in ('SENDING','ACCEPTED','UNKNOWN') and created_at>now()-interval '24 hours')) then return false; end if;
 insert into public.ujn_operator_invites(id,phone,service,operator_id,evidence) values(p_id,p_phone,p_service,p_operator,p_evidence);
 return true;
end $$;

create function public.ujn_route_operator_reply(p_contact uuid,p_channel uuid,p_event text,p_text text,p_reference text)
returns boolean language plpgsql set search_path='' as $$
declare i public.ujn_operator_invites; c public.ujn_conversations; phone_value text; result jsonb;
begin
 select '+'||phone into phone_value from public.ujn_contacts where id=p_contact;
 select * into i from public.ujn_operator_invites where phone=phone_value and
 ((state='ACCEPTED' and (provider_id=p_reference or created_at>now()-interval '7 days'))
 or (state='ANSWERED' and conversation_id in (select id from public.ujn_conversations where contact_id=p_contact and state='HUMAN')))
 order by (provider_id=p_reference) desc nulls last,created_at desc limit 1 for update;
 if not found then return false; end if;
 perform pg_advisory_xact_lock(hashtext(p_contact::text));
 select * into c from public.ujn_conversations where contact_id=p_contact and state='HUMAN' order by updated_at desc limit 1;
 result:=public.ujn_ingest(p_contact,coalesce(c.service_id,i.service),p_event,p_text,p_channel);
 if not (result->>'duplicate')::boolean then
 update public.ujn_conversations set state='HUMAN',assigned_to=coalesce(assigned_to,i.operator_id),bot_lease_until=null,revision=revision+1 where id=(result#>>'{conversation,id}')::uuid;
 update public.ujn_contacts set current_service=coalesce(c.service_id,i.service) where id=p_contact;
 end if;
 update public.ujn_operator_invites set state='ANSWERED',conversation_id=(result#>>'{conversation,id}')::uuid where id=i.id;
 return true;
end $$;
revoke all on function public.ujn_reserve_operator_invite(uuid,text,text,uuid,text), public.ujn_route_operator_reply(uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.ujn_reserve_operator_invite(uuid,text,text,uuid,text), public.ujn_route_operator_reply(uuid,uuid,text,text,text) to service_role;
