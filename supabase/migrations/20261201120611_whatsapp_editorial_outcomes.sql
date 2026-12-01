create view public.ujn_wa_editorial_outcomes_v
with (security_invoker = true)
as
with turns as (
    select bot.conversation_id, customer.created_at as question_at,
           lower(regexp_replace(trim(customer.body), '[^[:alnum:]]+', ' ', 'g')) as question,
           bot.payload #>> '{audit,result}' as result,
           (bot.payload #>> '{audit,escalated}') = 'true' as escalated,
           extract(epoch from (bot.created_at - customer.created_at)) as response_seconds
    from public.ujn_messages bot
    join public.ujn_messages customer
      on customer.event_key || ':reply' = bot.event_key
      and customer.conversation_id = bot.conversation_id
      and customer.sender = 'CUSTOMER'
    where bot.sender = 'BOT'
      and bot.created_at >= now() - interval '7 days'
      and bot.event_key like 'ujnwa:%'
      and bot.payload ->> 'source' in ('editorial_self_service', 'editorial_handoff')
),
conversation_outcomes as (
    select conversation_id, bool_or(result = 'customer_confirmed') as confirmed,
           bool_or(escalated) as escalated, min(question_at) as started_at
    from turns
    group by conversation_id
),
first_useful as (
    select distinct on (conversation_id) response_seconds
    from turns
    where result in ('useful_answer', 'confirmed') and response_seconds >= 0
    order by conversation_id, question_at
),
repeated as (
    select conversation_id, question
    from turns
    where length(question) >= 8
      and result in ('useful_answer', 'confirmed')
    group by conversation_id, question
    having count(*) > 1
)
select
    (select count(*) from conversation_outcomes) as conversations,
    (select round(percentile_cont(0.5) within group (order by response_seconds)::numeric, 1)
       from first_useful) as median_useful_seconds,
    (select count(*) from conversation_outcomes k
       where k.confirmed and not k.escalated and not exists (
           select 1 from public.ujn_messages agent
           where agent.conversation_id = k.conversation_id and agent.sender = 'AGENT'
             and agent.created_at >= k.started_at
       )) as confirmed_without_human,
    (select count(*) from conversation_outcomes where escalated) as escalated,
    (select count(distinct conversation_id) from repeated) as repeated_question_conversations;

revoke all on public.ujn_wa_editorial_outcomes_v from public, anon, authenticated;
grant select on public.ujn_wa_editorial_outcomes_v to service_role;
