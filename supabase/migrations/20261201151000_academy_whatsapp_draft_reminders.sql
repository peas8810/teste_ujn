create extension if not exists pg_net with schema extensions;

alter table public.academy_request_drafts
  add column reminder_draft_id uuid not null default gen_random_uuid();

create function academy_private.keep_draft_reminder_id()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.reminder_draft_id := gen_random_uuid();
  else
    new.reminder_draft_id := old.reminder_draft_id;
  end if;
  return new;
end;
$$;

revoke all on function academy_private.keep_draft_reminder_id() from public, anon, authenticated;
create trigger academy_draft_reminder_id
  before insert or update of reminder_draft_id on public.academy_request_drafts
  for each row execute function academy_private.keep_draft_reminder_id();

create table public.ujn_academy_reminder_settings (
  id boolean primary key default true check (id),
  waba_id text check (waba_id ~ '^[0-9]{6,30}$'),
  template_state text not null default 'NOT_CHECKED',
  checked_at timestamptz
);
insert into public.ujn_academy_reminder_settings default values;

create table public.ujn_academy_reminder_deliveries (
  draft_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  phone_digest bytea not null,
  state text not null default 'SENDING' check (state in ('SENDING','ACCEPTED','REJECTED','UNKNOWN')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  provider_message_id text,
  provider_code integer
);

alter table public.ujn_academy_reminder_settings enable row level security;
alter table public.ujn_academy_reminder_deliveries enable row level security;
revoke all on public.ujn_academy_reminder_settings, public.ujn_academy_reminder_deliveries from public, anon, authenticated;
grant select, update on public.ujn_academy_reminder_settings to service_role;
grant select, update, insert on public.ujn_academy_reminder_deliveries to service_role;

create view academy_private.academy_reminder_candidates as
select d.reminder_draft_id as draft_id, d.user_id, phone.digits as phone, d.updated_at
from public.academy_request_drafts d
join auth.users u on u.id = d.user_id and u.email_confirmed_at is not null
join public.academy_profiles p on p.user_id = d.user_id
left join public.academy_notification_preferences n on n.user_id = d.user_id
cross join lateral (select substr(p.whatsapp_phone, 2) as digits) phone
left join public.ujn_mkt_contacts c on c.phone = phone.digits
left join public.ujn_institutional_notice_permissions a
  on a.contact_id = c.id and a.notice_scope = 'SERVICE_NOTICE'
where p.whatsapp_phone is not null
  and d.updated_at between now() - interval '30 days' and now() - interval '24 hours'
  and (nullif(btrim(d.payload->>'activity'), '') is not null
       or nullif(btrim(d.payload->>'description'), '') is not null
       or nullif(btrim(d.payload->>'start'), '') is not null
       or nullif(btrim(d.payload->>'end'), '') is not null)
  and a.status is distinct from 'REVOKED'
  and (
    (n.whatsapp_opt_in and n.whatsapp_opt_in_at is not null
     and regexp_replace(n.whatsapp_phone, '[^0-9]', '', 'g') = phone.digits)
    or (a.status = 'APPROVED' and a.verified_at is not null
        and (n.user_id is null or (n.whatsapp_opt_in and
             regexp_replace(n.whatsapp_phone, '[^0-9]', '', 'g') = phone.digits)))
  )
  and not exists (select 1 from public.academy_requests r
                  where r.user_id = d.user_id and r.created_at >= d.updated_at - interval '5 minutes');

revoke all on academy_private.academy_reminder_candidates from public, anon, authenticated;

create function public.ujn_claim_academy_draft_notice()
returns table (draft_id uuid, phone text)
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('ujn_academy_draft_notice'));
  update public.ujn_academy_reminder_deliveries
    set state = 'UNKNOWN', updated_at = now()
    where state = 'SENDING' and created_at < now() - interval '10 minutes';
  return query
    with next_draft as (
      select c.draft_id, c.user_id, c.phone, sha256(convert_to(c.phone, 'UTF8')) as digest
      from academy_private.academy_reminder_candidates c
      where not exists (
        select 1 from public.ujn_academy_reminder_deliveries v
        where v.draft_id = c.draft_id
           or (v.phone_digest = sha256(convert_to(c.phone, 'UTF8')) and v.created_at >= now() - interval '7 days')
      )
      order by c.updated_at, c.draft_id
      limit 1
    ), claimed as (
      insert into public.ujn_academy_reminder_deliveries (draft_id, user_id, phone_digest)
      select c.draft_id, c.user_id, c.digest from next_draft c
      on conflict on constraint ujn_academy_reminder_deliveries_pkey do nothing
      returning ujn_academy_reminder_deliveries.draft_id
    )
    select c.draft_id, c.phone from next_draft c join claimed v on v.draft_id = c.draft_id;
end;
$$;
revoke all on function public.ujn_claim_academy_draft_notice() from public, anon, authenticated;
grant execute on function public.ujn_claim_academy_draft_notice() to service_role;
grant usage on schema academy_private to service_role;
grant select on academy_private.academy_reminder_candidates to service_role;


create table academy_private.academy_reminder_invocations (
  digest bytea primary key,
  expires_at timestamptz not null
);
revoke all on academy_private.academy_reminder_invocations from public, anon, authenticated;
grant delete on academy_private.academy_reminder_invocations to service_role;
grant select (digest, expires_at) on academy_private.academy_reminder_invocations to service_role;

create function public.ujn_consume_academy_reminder_invocation(p_token text)
returns boolean language sql set search_path = '' as $$
  with consumed as (
    delete from academy_private.academy_reminder_invocations
    where digest = sha256(convert_to(p_token, 'UTF8')) and expires_at > now()
    returning 1
  )
  select exists(select 1 from consumed);
$$;
revoke all on function public.ujn_consume_academy_reminder_invocation(text) from public, anon, authenticated;
grant execute on function public.ujn_consume_academy_reminder_invocation(text) to service_role;

create function academy_private.dispatch_academy_reminders()
returns bigint language plpgsql set search_path = '' as $$
declare
  scheduler_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  delete from academy_private.academy_reminder_invocations where expires_at <= now();
  insert into academy_private.academy_reminder_invocations
    values (sha256(convert_to(scheduler_token, 'UTF8')), now() + interval '2 minutes');
  return net.http_post(
    url := 'https://jufnkfyvqgkrxsbctqqk.supabase.co/functions/v1/ujn-editorial-template-gateway',
    headers := jsonb_build_object('content-type', 'application/json', 'x-ujn-academy-scheduler', scheduler_token),
    body := '{"action":"academy_draft_reminders"}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;
revoke all on function academy_private.dispatch_academy_reminders() from public, anon, authenticated;

select cron.schedule(
  'ujn-academy-whatsapp-draft-reminders',
  '*/15 * * * *',
  'select academy_private.dispatch_academy_reminders()'
);
