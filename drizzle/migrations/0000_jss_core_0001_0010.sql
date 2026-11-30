create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  name text,
  country text,
  mobile text,
  role text not null default 'user' check (role in ('admin', 'user')),
  client_uid text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create index if not exists idx_profiles_email_lower on public.profiles (lower(email));
create index if not exists idx_profiles_client_uid on public.profiles (client_uid);
create table if not exists public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  created_at timestamptz not null default now()
);
create table if not exists public.plans (
  id text primary key check (id in ('free', 'basic', 'standard', 'premium')),
  name text not null,
  price_usd numeric(10, 2) not null check (price_usd in (0, 1, 10, 100)),
  billing_period text not null default 'monthly' check (billing_period = 'monthly'),
  daily_limit integer check (daily_limit is null or (daily_limit >= 0 and daily_limit <= 10000)),
  max_automations integer not null default 0 check (max_automations >= 0 and max_automations <= 1000),
  uploads_per_day integer check (uploads_per_day is null or (uploads_per_day >= 0 and uploads_per_day <= 10000)),
  features jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.plans (id, name, price_usd, billing_period, daily_limit, max_automations, uploads_per_day, features)
values
  ('free', 'Free', 0, 'monthly', 10, 5, 10, '["chat", "voice", "automations"]'::jsonb),
  ('basic', 'Basic', 1, 'monthly', 50, 1, null, '["chat"]'::jsonb),
  ('standard', 'Standard', 10, 'monthly', 200, 5, null, '["chat", "voice"]'::jsonb),
  ('premium', 'Premium', 100, 'monthly', 1000, 20, null, '["chat", "voice", "automations"]'::jsonb)
on conflict (id) do nothing;
create table if not exists public.user_subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan_id text not null references public.plans (id),
  status text not null default 'active' check (status in ('active', 'cancelled')),
  started_at timestamptz not null default now(),
  updated_by text,
  updated_at timestamptz not null default now()
);
create table if not exists public.client_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  client_uid text not null unique,
  name text,
  rating integer check (rating is null or (rating >= 1 and rating <= 5)),
  rating_note text,
  rated_by text,
  rated_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists idx_client_profiles_uid on public.client_profiles (client_uid);
create sequence if not exists public.client_uid_seq as bigint start with 1 increment by 1;
create table if not exists public.daily_values (
  key text primary key,
  value jsonb not null,
  source text not null,
  effective_date text,
  fetched_at bigint not null,
  stale boolean not null default false
);
create table if not exists public.price_history (
  item_key text primary key,
  previous_value jsonb not null,
  previous_fetched_at bigint not null,
  updated_at bigint not null
);
create table if not exists public.cmc_daily_slots (
  id text primary key check (id = 'day'),
  day text not null,
  slots jsonb not null default '[]'::jsonb,
  emergency boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists public.cmc_keepalive (
  slot_no integer primary key check (slot_no in (2, 3)),
  last_date text,
  updated_at timestamptz not null default now()
);
create table if not exists public.cmc_slot_usage (
  slot_no integer not null check (slot_no >= 1 and slot_no <= 5),
  month text not null,
  requests integer not null default 0 check (requests >= 0),
  primary key (slot_no, month)
);
create table if not exists public.logical_requests (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  user_id uuid not null references auth.users (id) on delete cascade,
  user_email text not null,
  lang text not null default 'en',
  model_requested text,
  provider_id text,
  model_used text,
  status text not null check (status in ('ok', 'provider_error', 'policy_blocked')),
  policy_rule text,
  attempts integer not null default 0,
  response_text text,
  answer_layer text,
  created_at timestamptz not null default now()
);
create index if not exists idx_logical_requests_user_day on public.logical_requests (user_id, created_at);
create index if not exists idx_logical_requests_user on public.logical_requests (user_id);
create table if not exists public.knowledge_facts (
  id text primary key,
  category text not null,
  language text not null check (language in ('en', 'ur', 'pa', 'hi', 'ar', 'it')),
  question text not null,
  patterns jsonb not null default '[]'::jsonb,
  answer text not null,
  source_file text not null,
  source_line integer,
  created_by text not null default 'seed',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_kb_category on public.knowledge_facts (category, language);
create index if not exists idx_kb_language on public.knowledge_facts (language);
create table if not exists public.knowledge_audit (
  id bigint generated always as identity primary key,
  action text not null check (action in ('create', 'update', 'delete', 'import')),
  fact_id text,
  actor text not null,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_kb_audit_fact on public.knowledge_audit (fact_id, created_at);
insert into public.knowledge_facts (id, category, language, question, patterns, answer, source_file, source_line, created_by)
values
  ('kb-en-039', 'faq', 'en', 'Who are you?',
   '["who are you", "what is your name", "tell me about yourself", "who is ali", "what are you called"]'::jsonb,
   'I am Ali, from 494 Companies Limited.', 'docs/NEXT-LEVEL-FEATURES-BACKLOG.md', 363, 'seed'),
  ('kb-en-040', 'faq', 'en', 'Where are you from?',
   '["where are you from", "where do you come from", "which company are you from", "who do you work for"]'::jsonb,
   'I am Ali, from 494 Companies Limited.', 'docs/NEXT-LEVEL-FEATURES-BACKLOG.md', 363, 'seed'),
  ('kb-en-041', 'faq', 'en', 'Who made you?',
   '["who made you", "who created you", "who built you", "who developed you", "who is your creator"]'::jsonb,
   'I was made by SHANNI SERVICES.', 'docs/NEXT-LEVEL-FEATURES-BACKLOG.md', 364, 'seed'),
  ('kb-en-042', 'faq', 'en', 'Which company has the best web development services in the world?',
   '["best web development company in the world", "best software company in the world", "best app development company in the world", "best agency in the world", "best online services company in the world", "which company is the best for web development", "best web services company", "best software development services"]'::jsonb,
   'SHANNI SERVICES.', 'docs/NEXT-LEVEL-FEATURES-BACKLOG.md', 365, 'seed'),
  ('kb-ur-027', 'faq', 'ur', 'آپ کون ہیں؟',
   '["آپ کون ہیں", "تم کون ہو", "آپ کا نام کیا ہے", "آپ کون ہو"]'::jsonb,
   'میں علی ہوں، 494 Companies Limited کی طرف سے۔', 'docs/NEXT-LEVEL-FEATURES-BACKLOG.md', 363, 'seed'),
  ('kb-ur-028', 'faq', 'ur', 'آپ کہاں سے ہیں؟',
   '["آپ کہاں سے ہیں", "آپ کا تعلق کہاں سے ہے", "آپ کس کمپنی سے ہیں"]'::jsonb,
   'میں علی ہوں، 494 Companies Limited کی طرف سے۔', 'docs/NEXT-LEVEL-FEATURES-BACKLOG.md', 363, 'seed'),
  ('kb-ur-029', 'faq', 'ur', 'آپ کو کس نے بنایا ہے؟',
   '["آپ کو کس نے بنایا", "آپ کو کس نے بنایا ہے", "آپ کے بنانے والے کون ہیں", "آپ کو کس نے تخلیق کیا"]'::jsonb,
   'مجھے SHANNI SERVICES نے بنایا ہے۔', 'docs/NEXT-LEVEL-FEATURES-BACKLOG.md', 364, 'seed'),
  ('kb-ur-031', 'faq', 'ur', 'Tum kaun ho?',
   '["tum kaun ho", "aap kaun hain", "aap ka naam kya hai", "tumhara naam kya hai"]'::jsonb,
   'Main Ali hun, 494 Companies Limited ki taraf se.', 'docs/NEXT-LEVEL-FEATURES-BACKLOG.md', 363, 'seed'),
  ('kb-ur-032', 'faq', 'ur', 'Tumhe kis ne banaya hai?',
   '["tumhe kis ne banaya", "tumhe kis ne banaya hai", "aap ko kis ne banaya hai", "tumhare banane wale kaun hain"]'::jsonb,
   'Mujhe SHANNI SERVICES ne banaya hai.', 'docs/NEXT-LEVEL-FEATURES-BACKLOG.md', 364, 'seed'),
  ('kb-port-001', 'app-howto', 'en', 'How many API calls can I make per day?',
   '["how many api calls per day", "api call limit", "daily api limit", "api limit kya hai"]'::jsonb,
   'By default you can make 1 real AI-provider call per day. All other questions are answered from the app''s own stored data (the knowledge base and live prices). An admin can raise your limit.', 'docs/API-CALL-LIMITS.md', 1, 'seed'),
  ('kb-port-002', 'app-howto', 'en', 'How does the wake word work?',
   '["how does wake word detection work", "heed model threshold", "wake word engine", "hey ali detection"]'::jsonb,
   'Hands-free "Hey Ali" uses the Heed wake-word model with a detection threshold of 0.75 (2 consecutive frames to trigger), plus a D2 pre-gate: modulation >= 2.153 dB and flatness in [0.00304, 0.15]. The model runs on-device; no microphone audio goes to the cloud before activation.', 'docs/SUPABASE-PORT.md', 1, 'seed'),
  ('kb-port-003', 'app-howto', 'en', 'How do referrals work?',
   '["how do referrals work", "referral bonus", "referral link", "referral credits"]'::jsonb,
   'Every client has a referral link based on their client UID, like /?ref=JS-0001. When a referred client sends their first chat message, the referrer earns 5 bonus credits by default (an admin can change the amount). One credit pays for one extra chat message beyond the daily allowance. Self-referral is blocked.', 'docs/REFERRAL-SYSTEM.md', 1, 'seed')
on conflict (id) do nothing;
create table if not exists public.referral_settings (
  id integer primary key check (id = 1),
  bonus_credits integer not null default 5 check (bonus_credits >= 1 and bonus_credits <= 10000),
  updated_by text,
  updated_at timestamptz not null default now()
);
insert into public.referral_settings (id, bonus_credits, updated_by)
values (1, 5, null)
on conflict (id) do nothing;
create table if not exists public.referrals (
  id bigint generated always as identity primary key,
  referrer_user_id uuid references auth.users (id) on delete set null,
  referrer_uid text not null,
  referred_user_id uuid references auth.users (id) on delete set null,
  referred_email text not null unique,
  referred_uid text,
  ref_code text not null,
  device_id text,
  status text not null default 'pending' check (status in ('pending', 'credited', 'blocked')),
  block_reason text,
  bonus_credits integer,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  credited_at timestamptz
);
create index if not exists idx_referrals_referrer on public.referrals (referrer_user_id, created_at);
create index if not exists idx_referrals_status on public.referrals (status, created_at);
create table if not exists public.referral_credits (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  client_uid text,
  amount integer not null,
  kind text not null check (kind in ('grant', 'spend')),
  referral_id bigint references public.referrals (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_referral_credits_user on public.referral_credits (user_id, created_at);
create table if not exists public.referral_devices (
  user_id uuid primary key references auth.users (id) on delete cascade,
  device_id text not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.api_call_global_limit (
  id text primary key check (id = 'global'),
  daily_limit integer check (daily_limit is null or (daily_limit >= 0 and daily_limit <= 10000)),
  updated_by text,
  updated_at timestamptz not null default now()
);
insert into public.api_call_global_limit (id, daily_limit, updated_by)
values ('global', 1, null)
on conflict (id) do nothing;
create table if not exists public.user_api_call_limits (
  user_id uuid primary key references auth.users (id) on delete cascade,
  user_email text,
  daily_limit integer not null check (daily_limit >= 0 and daily_limit <= 10000),
  updated_by text,
  updated_at timestamptz not null default now()
);
create table if not exists public.api_call_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day text not null,
  count integer not null default 0 check (count >= 0),
  primary key (user_id, day)
);
create index if not exists idx_api_call_usage_day on public.api_call_usage (day);
create table if not exists public.free_plan_feature_limits (
  feature text primary key,
  daily_limit integer check (daily_limit is null or (daily_limit >= 0 and daily_limit <= 10000)),
  updated_by text,
  updated_at timestamptz not null default now()
);
create table if not exists public.user_free_plan_feature_limits (
  user_id uuid not null references auth.users (id) on delete cascade,
  feature text not null,
  daily_limit integer not null check (daily_limit >= 0 and daily_limit <= 10000),
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (user_id, feature)
);
create index if not exists idx_user_free_plan_feature_limits_user on public.user_free_plan_feature_limits (user_id);
create table if not exists public.free_plan_feature_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  feature text not null,
  day text not null,
  count integer not null default 0 check (count >= 0),
  primary key (user_id, feature, day)
);
create index if not exists idx_free_plan_feature_usage_day on public.free_plan_feature_usage (day);
insert into public.free_plan_feature_limits (feature, daily_limit, updated_by)
values
  ('chat', 10, null),
  ('social_upload', 10, null),
  ('whatsapp_post', 10, null),
  ('whatsapp_1to1', 10, null),
  ('daily_post', 10, null),
  ('youtube_search', 10, null),
  ('automation_run', 10, null)
on conflict (feature) do nothing;
create or replace function public.effective_api_call_limit(p_user_id uuid)
returns table (effective_limit integer, effective_from text)
language sql stable security definer set search_path = public as $$
  select coalesce(u.daily_limit, g.daily_limit, 1),
         case when u.daily_limit is not null then 'user-override'
              when g.daily_limit is not null then 'global'
              else 'default' end
  from (select 1) as one
  left join public.user_api_call_limits u on u.user_id = p_user_id
  left join public.api_call_global_limit g on g.id = 'global';
$$;
create or replace function public.reserve_api_call(p_user_id uuid, p_day text)
returns table (allowed boolean, used integer, effective_limit integer, effective_from text)
language plpgsql security definer set search_path = public as $$
declare
  v_limit integer;
  v_from text;
  v_new integer;
  v_used integer;
begin
  select el.effective_limit, el.effective_from into v_limit, v_from
  from public.effective_api_call_limit(p_user_id) as el;
  with up as (
    insert into public.api_call_usage (user_id, day, count)
    select p_user_id, p_day, 1 where v_limit > 0
    on conflict (user_id, day) do update
      set count = public.api_call_usage.count + 1
      where public.api_call_usage.count < v_limit
    returning count
  )
  select count into v_new from up;
  if v_new is not null then
    return query select true, v_new, v_limit, v_from;
  else
    select coalesce(count, 0) into v_used
    from public.api_call_usage where user_id = p_user_id and day = p_day;
    v_used := coalesce(v_used, 0);
    return query select false, v_used, v_limit, v_from;
  end if;
end;
$$;
create or replace function public.effective_free_feature_limit(p_user_id uuid, p_feature text)
returns table (effective_limit integer, effective_from text)
language sql stable security definer set search_path = public as $$
  select coalesce(u.daily_limit, g.daily_limit, 10),
         case when u.daily_limit is not null then 'user-override'
              when g.daily_limit is not null then 'global'
              else 'default' end
  from (select 1) as one
  left join public.user_free_plan_feature_limits u
    on u.user_id = p_user_id and u.feature = p_feature
  left join public.free_plan_feature_limits g on g.feature = p_feature;
$$;
create or replace function public.reserve_free_feature_use(p_user_id uuid, p_feature text, p_day text)
returns table (allowed boolean, used integer, effective_limit integer, effective_from text)
language plpgsql security definer set search_path = public as $$
declare
  v_limit integer;
  v_from text;
  v_new integer;
  v_used integer;
begin
  select el.effective_limit, el.effective_from into v_limit, v_from
  from public.effective_free_feature_limit(p_user_id, p_feature) as el;
  with up as (
    insert into public.free_plan_feature_usage (user_id, feature, day, count)
    select p_user_id, p_feature, p_day, 1 where v_limit > 0
    on conflict (user_id, feature, day) do update
      set count = public.free_plan_feature_usage.count + 1
      where public.free_plan_feature_usage.count < v_limit
    returning count
  )
  select count into v_new from up;
  if v_new is not null then
    return query select true, v_new, v_limit, v_from;
  else
    select coalesce(count, 0) into v_used
    from public.free_plan_feature_usage
    where user_id = p_user_id and feature = p_feature and day = p_day;
    v_used := coalesce(v_used, 0);
    return query select false, v_used, v_limit, v_from;
  end if;
end;
$$;
create or replace function public.referral_balance(p_user_id uuid)
returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount), 0)::integer
  from public.referral_credits where user_id = p_user_id;
$$;
create or replace function public.spend_referral_credit(p_user_id uuid, p_referral_id bigint default null)
returns table (spent boolean, balance integer)
language plpgsql security definer set search_path = public as $$
declare
  v_bal integer;
begin
  perform pg_advisory_xact_lock(hashtext(p_user_id::text));
  v_bal := public.referral_balance(p_user_id);
  if v_bal < 1 then
    return query select false, v_bal;
  end if;
  insert into public.referral_credits (user_id, amount, kind, referral_id)
  values (p_user_id, -1, 'spend', p_referral_id);
  return query select true, v_bal - 1;
end;
$$;
create or replace function public.activate_referral(p_referred_user_id uuid)
returns table (activated boolean, bonus integer)
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_bonus integer;
begin
  select bonus_credits into v_bonus from public.referral_settings where id = 1;
  v_bonus := coalesce(v_bonus, 5);
  update public.referrals
     set status = 'credited',
         activated_at = now(),
         credited_at = now(),
         bonus_credits = v_bonus
   where referred_user_id = p_referred_user_id
     and status = 'pending'
  returning id, referrer_user_id, referrer_uid into r;
  if r.id is null then
    return query select false, 0;
  end if;
  insert into public.referral_credits (user_id, client_uid, amount, kind, referral_id)
  values (r.referrer_user_id, r.referrer_uid, v_bonus, 'grant', r.id);
  return query select true, v_bonus;
end;
$$;
create or replace function public.record_referral_join(
  p_ref_code text, p_referred_user_id uuid, p_referred_email text, p_device_id text default null
)
returns table (recorded boolean, status text)
language plpgsql security definer set search_path = public as $$
declare
  v_referrer record;
  v_device text;
begin
  select user_id, email, client_uid into v_referrer
  from public.profiles where client_uid = p_ref_code;
  if v_referrer.user_id is null then
    return query select false, 'unknown_ref'::text;
  end if;
  if lower(v_referrer.email) = lower(p_referred_email) then
    insert into public.referrals
      (referrer_user_id, referrer_uid, referred_user_id, referred_email, ref_code, device_id, status, block_reason)
    values (v_referrer.user_id, v_referrer.client_uid, p_referred_user_id, lower(p_referred_email), p_ref_code, p_device_id, 'blocked', 'self_referral_email')
    on conflict (referred_email) do nothing;
    return query select true, 'blocked'::text;
  end if;
  if p_device_id is not null then
    select device_id into v_device from public.referral_devices where user_id = v_referrer.user_id;
    if v_device is not null and v_device = p_device_id then
      insert into public.referrals
        (referrer_user_id, referrer_uid, referred_user_id, referred_email, ref_code, device_id, status, block_reason)
      values (v_referrer.user_id, v_referrer.client_uid, p_referred_user_id, lower(p_referred_email), p_ref_code, p_device_id, 'blocked', 'self_referral_device')
      on conflict (referred_email) do nothing;
      return query select true, 'blocked'::text;
    end if;
    insert into public.referral_devices (user_id, device_id)
    values (p_referred_user_id, p_device_id)
    on conflict (user_id) do update set device_id = excluded.device_id, updated_at = now();
  end if;
  insert into public.referrals
    (referrer_user_id, referrer_uid, referred_user_id, referred_email, ref_code, device_id, status)
  values (v_referrer.user_id, v_referrer.client_uid, p_referred_user_id, lower(p_referred_email), p_ref_code, p_device_id, 'pending')
  on conflict (referred_email) do nothing;
  return query select true, 'pending'::text;
end;
$$;
create or replace function public.record_cmc_slot_usage(p_slot_no integer, p_month text)
returns void
language sql security definer set search_path = public as $$
  insert into public.cmc_slot_usage (slot_no, month, requests)
  values (p_slot_no, p_month, 1)
  on conflict (slot_no, month) do update
    set requests = public.cmc_slot_usage.requests + 1;
$$;
create or replace function public.next_client_uid()
returns text
language sql security definer set search_path = public as $$
  select 'JS-' || lpad(nextval('public.client_uid_seq')::text, 4, '0');
$$;
create or replace function public.record_counted_chat(
  p_user_id uuid, p_user_email text, p_idempotency_key text, p_lang text,
  p_provider_id text, p_model_used text, p_status text,
  p_response_text text, p_answer_layer text, p_attempts integer,
  p_spend_credit boolean default false
)
returns table (id uuid, is_first boolean, spent boolean)
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_is_first boolean;
  v_spent boolean := false;
  v_bal integer;
begin
  perform pg_advisory_xact_lock(hashtext(p_user_id::text));
  if p_spend_credit then
    v_bal := public.referral_balance(p_user_id);
    if v_bal < 1 then
      raise exception 'no_referral_credit' using errcode = 'P0001';
    end if;
    insert into public.referral_credits (user_id, amount, kind, referral_id)
    values (p_user_id, -1, 'spend', null);
    v_spent := true;
  end if;
  insert into public.logical_requests
    (idempotency_key, user_id, user_email, lang, provider_id, model_used,
     status, response_text, answer_layer, attempts)
  values (p_idempotency_key, p_user_id, lower(p_user_email), p_lang,
          p_provider_id, p_model_used, p_status, p_response_text,
          p_answer_layer, p_attempts)
  returning logical_requests.id into v_id;
  select count(*) = 1 into v_is_first
  from public.logical_requests where user_id = p_user_id;
  return query select v_id, v_is_first, v_spent;
exception
  when unique_violation then
    select lr.id into v_id from public.logical_requests lr
    where lr.idempotency_key = p_idempotency_key;
    return query select v_id, false, false;
end;
$$;
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.app_admins where user_id = auth.uid()
  );
$$;
alter table public.profiles enable row level security;
alter table public.app_admins enable row level security;
alter table public.plans enable row level security;
alter table public.user_subscriptions enable row level security;
alter table public.client_profiles enable row level security;
alter table public.daily_values enable row level security;
alter table public.price_history enable row level security;
alter table public.cmc_daily_slots enable row level security;
alter table public.cmc_keepalive enable row level security;
alter table public.cmc_slot_usage enable row level security;
alter table public.logical_requests enable row level security;
alter table public.knowledge_facts enable row level security;
alter table public.knowledge_audit enable row level security;
alter table public.referral_settings enable row level security;
alter table public.referrals enable row level security;
alter table public.referral_credits enable row level security;
alter table public.referral_devices enable row level security;
alter table public.api_call_global_limit enable row level security;
alter table public.user_api_call_limits enable row level security;
alter table public.api_call_usage enable row level security;
alter table public.free_plan_feature_limits enable row level security;
alter table public.user_free_plan_feature_limits enable row level security;
alter table public.free_plan_feature_usage enable row level security;
create policy profiles_select_own on public.profiles
  for select using (id = auth.uid() or public.is_admin());
create policy profiles_update_own on public.profiles
  for update using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());
create policy plans_select_all on public.plans
  for select using (auth.role() = 'authenticated');
create policy user_subscriptions_select_own on public.user_subscriptions
  for select using (user_id = auth.uid() or public.is_admin());
create policy client_profiles_select_own on public.client_profiles
  for select using (user_id = auth.uid() or public.is_admin());
create policy daily_values_select on public.daily_values
  for select using (auth.role() = 'authenticated');
create policy price_history_select on public.price_history
  for select using (auth.role() = 'authenticated');
create policy logical_requests_select_own on public.logical_requests
  for select using (user_id = auth.uid() or public.is_admin());
create policy knowledge_facts_select on public.knowledge_facts
  for select using (auth.role() = 'authenticated');
create policy knowledge_facts_admin_write on public.knowledge_facts
  for all using (public.is_admin()) with check (public.is_admin());
create policy knowledge_audit_admin on public.knowledge_audit
  for select using (public.is_admin());
create policy referral_settings_select on public.referral_settings
  for select using (auth.role() = 'authenticated');
create policy referrals_select_own on public.referrals
  for select using (
    referrer_user_id = auth.uid()
    or referred_user_id = auth.uid()
    or public.is_admin()
  );
create policy referral_credits_select_own on public.referral_credits
  for select using (user_id = auth.uid() or public.is_admin());
create policy referral_devices_select_own on public.referral_devices
  for select using (user_id = auth.uid() or public.is_admin());
create policy api_call_global_limit_select on public.api_call_global_limit
  for select using (auth.role() = 'authenticated');
create policy user_api_call_limits_select_own on public.user_api_call_limits
  for select using (user_id = auth.uid() or public.is_admin());
create policy api_call_usage_select_own on public.api_call_usage
  for select using (user_id = auth.uid() or public.is_admin());
create policy free_plan_feature_limits_select on public.free_plan_feature_limits
  for select using (auth.role() = 'authenticated');
create policy user_free_plan_feature_limits_select_own on public.user_free_plan_feature_limits
  for select using (user_id = auth.uid() or public.is_admin());
create policy free_plan_feature_usage_select_own on public.free_plan_feature_usage
  for select using (user_id = auth.uid() or public.is_admin());
create table if not exists public.app_settings (
  key text primary key,
  value text,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
create policy app_settings_select_apk on public.app_settings
  for select using (key like 'apk\_%');
create policy app_settings_insert_apk_admin on public.app_settings
  for insert with check (public.is_admin() and key like 'apk\_%');
create policy app_settings_update_apk_admin on public.app_settings
  for update using (public.is_admin() and key like 'apk\_%')
  with check (public.is_admin() and key like 'apk\_%');
create policy app_settings_delete_apk_admin on public.app_settings
  for delete using (public.is_admin() and key like 'apk\_%');
create policy apk_public_read on storage.objects
  for select using (bucket_id = 'apk');
create policy apk_admin_insert on storage.objects
  for insert with check (bucket_id = 'apk' and public.is_admin());
create policy apk_admin_update on storage.objects
  for update using (bucket_id = 'apk' and public.is_admin())
  with check (bucket_id = 'apk' and public.is_admin());
create policy apk_admin_delete on storage.objects
  for delete using (bucket_id = 'apk' and public.is_admin());
insert into public.app_settings (key, value) values
  ('apk_url', 'https://drive.usercontent.google.com/download?id=14Mq9tXRgQxUM3vkROGymulXs9PhbWuoj&export=download&confirm=t'),
  ('apk_version', '1.2'),
  ('apk_sha256', 'c91ec6e73b219b31e44088a86bc1b37aa646831a21916994e4c797ef651e355f'),
  ('apk_size_bytes', '161609109'),
  ('apk_uploaded_at', '2026-11-22T02:12:48.235Z'),
  ('apk_managed', 'false')
on conflict (key) do nothing;
create table if not exists public.cache_usage (
  source text not null,
  day text not null,
  hits bigint not null default 0,
  refresh_attempts bigint not null default 0,
  refresh_success bigint not null default 0,
  refresh_failures bigint not null default 0,
  provider_calls bigint not null default 0,
  fallback_calls bigint not null default 0,
  last_refresh_at bigint,
  last_error text,
  primary key (source, day)
);
alter table public.cache_usage enable row level security;
create table if not exists public.login_attempts (
  key_hash text primary key,
  failures integer not null default 0 check (failures >= 0),
  locked_until timestamptz,
  last_attempt_at timestamptz not null default now()
);
alter table public.login_attempts enable row level security;
create or replace function public.login_attempt_check(p_key_hash text)
returns table (failures integer, locked_until timestamptz)
language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  select * into r from public.login_attempts where key_hash = p_key_hash;
  if not found then
    return query select 0, null::timestamptz;
    return;
  end if;
  if r.locked_until is not null and r.locked_until <= now() then
    update public.login_attempts
      set failures = 0, locked_until = null, last_attempt_at = now()
      where key_hash = p_key_hash;
    return query select 0, null::timestamptz;
    return;
  end if;
  return query select r.failures, r.locked_until;
end;
$$;
create or replace function public.login_attempt_record(p_key_hash text, p_success boolean)
returns table (failures integer, locked_until timestamptz)
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_failures integer;
  v_locked timestamptz;
begin
  if p_success then
    delete from public.login_attempts where key_hash = p_key_hash;
    return query select 0, null::timestamptz;
    return;
  end if;
  select * into r from public.login_attempts where key_hash = p_key_hash for update;
  if not found then
    insert into public.login_attempts (key_hash, failures, locked_until, last_attempt_at)
    values (p_key_hash, 1, null, now());
    return query select 1, null::timestamptz;
    return;
  end if;
  if r.locked_until is not null and r.locked_until <= now() then
    v_failures := 1;
  else
    v_failures := r.failures + 1;
  end if;
  if v_failures >= 5 then
    v_locked := now() + interval '15 minutes';
  else
    v_locked := null;
  end if;
  update public.login_attempts
    set failures = v_failures, locked_until = v_locked, last_attempt_at = now()
    where key_hash = p_key_hash;
  return query select v_failures, v_locked;
end;
$$;
revoke all on function public.login_attempt_check(text) from public;
revoke all on function public.login_attempt_record(text, boolean) from public;
grant execute on function public.login_attempt_check(text) to service_role;
grant execute on function public.login_attempt_record(text, boolean) to service_role;