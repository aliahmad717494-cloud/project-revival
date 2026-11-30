create table if not exists public.features (
  key text primary key,
  name text not null,
  description text not null default '',
  kind text not null default 'system',
  enabled_global boolean not null default true,
  updated_by text,
  updated_at timestamptz not null default now()
);
create table if not exists public.feature_config_versions (
  id bigint generated always as identity primary key,
  feature_key text not null,
  version integer not null,
  config_json jsonb not null default '{}'::jsonb,
  created_by text,
  created_at timestamptz not null default now(),
  unique (feature_key, version)
);
create index if not exists idx_feature_config_versions_key
  on public.feature_config_versions (feature_key, version desc);
create table if not exists public.feature_visibility (
  feature_key text primary key,
  plans_json jsonb not null default '[]'::jsonb,
  groups_json jsonb not null default '[]'::jsonb,
  available_from timestamptz,
  available_until timestamptz,
  updated_by text,
  updated_at timestamptz not null default now()
);
create table if not exists public.feature_group_members (
  feature_key text not null,
  group_name text not null,
  user_email text not null,
  added_by text,
  added_at timestamptz not null default now(),
  primary key (feature_key, group_name, user_email)
);
create index if not exists idx_feature_group_members_user
  on public.feature_group_members (user_email);
create table if not exists public.releases (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('website', 'android')),
  version text not null,
  version_code integer,
  change_summary text not null default '',
  status text not null default 'draft'
    check (status in ('draft', 'gate_failed', 'blocked', 'published', 'failed', 'rolled_back')),
  failure_reason text,
  gate_json jsonb,
  created_by text,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  rolled_back_at timestamptz,
  rolled_back_to uuid
);
create index if not exists idx_releases_kind_status
  on public.releases (kind, status, created_at desc);
create table if not exists public.release_artifacts (
  id uuid primary key default gen_random_uuid(),
  release_id uuid not null references public.releases (id),
  filename text not null,
  sha256 text not null,
  size_bytes bigint not null,
  storage_path text not null,
  uploaded_by text,
  created_at timestamptz not null default now()
);
create index if not exists idx_release_artifacts_release
  on public.release_artifacts (release_id, created_at desc);
create table if not exists public.feature_usage_events (
  id bigint generated always as identity primary key,
  user_email text not null,
  feature_key text not null,
  event_type text not null check (event_type in ('view', 'use', 'complete', 'error', 'abandon')),
  platform text not null check (platform in ('website', 'android')),
  app_version text,
  plan text not null default 'free',
  created_at timestamptz not null default now()
);
create index if not exists idx_usage_events_feature_time
  on public.feature_usage_events (feature_key, created_at);
create index if not exists idx_usage_events_user_time
  on public.feature_usage_events (user_email, created_at);
create table if not exists public.client_feedback (
  id bigint generated always as identity primary key,
  user_email text not null,
  client_uid text,
  message text not null,
  contact_email text,
  status text not null default 'new'
    check (status in ('new', 'open', 'reviewing', 'planned', 'resolved', 'rejected')),
  type text not null default 'feedback'
    check (type in ('feedback', 'rating', 'problem', 'feature_request', 'improvement')),
  rating integer check (rating is null or (rating >= 1 and rating <= 5)),
  feature_key text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by text
);
create index if not exists idx_feedback_status
  on public.client_feedback (status, created_at);
create table if not exists public.feedback_notes (
  id bigint generated always as identity primary key,
  feedback_id bigint not null references public.client_feedback (id),
  author_email text not null,
  note text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_feedback_notes_feedback
  on public.feedback_notes (feedback_id, created_at);
create table if not exists public.client_notifications (
  id uuid primary key default gen_random_uuid(),
  user_email text not null,
  title text not null,
  body text not null,
  audience text not null default 'all',
  delivery_status text not null default 'queued'
    check (delivery_status in ('queued', 'sent', 'failed')),
  channel text not null default 'none',
  created_by text,
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);
create index if not exists idx_client_notifications_user
  on public.client_notifications (user_email, created_at desc);
create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null,
  action text not null,
  target text,
  before_json jsonb,
  after_json jsonb,
  result text not null
);
create index if not exists idx_admin_audit_at
  on public.admin_audit_log (at desc);
alter table public.profiles
  add column if not exists status text not null default 'active'
  check (status in ('active', 'suspended'));
alter table public.features enable row level security;
alter table public.feature_config_versions enable row level security;
alter table public.feature_visibility enable row level security;
alter table public.feature_group_members enable row level security;
alter table public.releases enable row level security;
alter table public.release_artifacts enable row level security;
alter table public.feature_usage_events enable row level security;
alter table public.client_feedback enable row level security;
alter table public.feedback_notes enable row level security;
alter table public.client_notifications enable row level security;
alter table public.admin_audit_log enable row level security;
create table if not exists public.briefing_settings (
  user_id uuid primary key,
  time text not null default '07:00'
    check (time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  features jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.briefing_admin_features (
  feature text primary key
    check (feature ~ '^[a-z][a-z0-9_-]{0,63}$'),
  enabled boolean not null default true,
  locked boolean not null default true,
  added_by text,
  created_at timestamptz not null default now()
);
alter table public.briefing_settings enable row level security;
alter table public.briefing_admin_features enable row level security;
create policy briefing_settings_select_own on public.briefing_settings
  for select using (user_id = auth.uid() or public.is_admin());
create policy briefing_settings_insert_own on public.briefing_settings
  for insert with check (user_id = auth.uid());
create policy briefing_settings_update_own on public.briefing_settings
  for update using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy briefing_admin_features_select_all on public.briefing_admin_features
  for select using (auth.uid() is not null);
create table if not exists public.user_profiles (
  user_id uuid primary key,
  username text unique
    check (username is null or (
      char_length(username) between 3 and 30
      and username ~ '^[a-z0-9._-]+$'
      and username !~ '^[._-]'
      and username !~ '[._-]$'
      and username not like '%..%'
    )),
  display_name text
    check (display_name is null or char_length(display_name) between 1 and 50),
  photo_url text,
  cover_url text,
  bio text
    check (bio is null or char_length(bio) <= 500),
  visibility text not null default 'private'
    check (visibility in ('private', 'public')),
  username_changed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists idx_user_profiles_username_lower
  on public.user_profiles (lower(username)) where username is not null;
create table if not exists public.username_history (
  id bigint generated always as identity primary key,
  username text not null,
  user_id uuid not null,
  released_at timestamptz not null,
  hold_until timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_username_history_name
  on public.username_history (username, hold_until);
create table if not exists public.notification_preferences (
  user_id uuid primary key,
  fajr boolean not null default false,
  dhuhr boolean not null default false,
  asr boolean not null default false,
  maghrib boolean not null default false,
  isha boolean not null default false,
  method integer
    check (method is null or (method >= 0 and method <= 23)),
  location_mode text not null default 'country'
    check (location_mode in ('city', 'country', 'coords')),
  city text,
  country text,
  latitude double precision
    check (latitude is null or (latitude >= -90 and latitude <= 90)),
  longitude double precision
    check (longitude is null or (longitude >= -180 and longitude <= 180)),
  lead_minutes integer not null default 10
    check (lead_minutes >= 0 and lead_minutes <= 60),
  jamaat_notify boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists public.reminders (
  id text primary key,
  user_id uuid not null,
  title text not null
    check (char_length(title) between 1 and 200),
  body text
    check (body is null or char_length(body) <= 1000),
  kind text not null
    check (kind in ('one-time', 'daily', 'weekly', 'custom', 'prayer')),
  fire_at timestamptz not null,
  repeat_json jsonb not null default '{}'::jsonb,
  next_fire_at timestamptz,
  native_scheduled boolean not null default false,
  status text not null default 'active'
    check (status in ('active', 'done', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_reminders_user_next
  on public.reminders (user_id, next_fire_at);
create index if not exists idx_reminders_user_status
  on public.reminders (user_id, status);
create table if not exists public.pages (
  id text primary key,
  slug text not null unique,
  title text not null,
  nav_label text not null,
  category text not null,
  sort_order integer not null default 0,
  visibility_json jsonb not null default '{"plans":[],"groups":[]}'::jsonb,
  is_system boolean not null default false,
  status text not null default 'published'
    check (status in ('draft', 'published', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_pages_category_order
  on public.pages (category, sort_order);
create table if not exists public.feature_plans (
  feature_key text not null,
  plan_id text not null
    check (plan_id in ('free', 'basic', 'standard', 'premium')),
  added_by text,
  created_at timestamptz not null default now(),
  primary key (feature_key, plan_id)
);
create index if not exists idx_feature_plans_plan
  on public.feature_plans (plan_id);
alter table public.client_notifications
  add column if not exists read_at timestamptz,
  add column if not exists fire_at timestamptz,
  add column if not exists payload_json jsonb;
alter table public.user_profiles enable row level security;
alter table public.username_history enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.reminders enable row level security;
alter table public.pages enable row level security;
alter table public.feature_plans enable row level security;
create policy user_profiles_select_own on public.user_profiles
  for select using (user_id = auth.uid() or public.is_admin());
create policy user_profiles_insert_own on public.user_profiles
  for insert with check (user_id = auth.uid());
create policy user_profiles_update_own on public.user_profiles
  for update using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy user_profiles_delete_admin on public.user_profiles
  for delete using (public.is_admin());
create policy username_history_select_own on public.username_history
  for select using (user_id = auth.uid() or public.is_admin());
create policy notification_preferences_select_own on public.notification_preferences
  for select using (user_id = auth.uid() or public.is_admin());
create policy notification_preferences_insert_own on public.notification_preferences
  for insert with check (user_id = auth.uid());
create policy notification_preferences_update_own on public.notification_preferences
  for update using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy notification_preferences_delete_own on public.notification_preferences
  for delete using (user_id = auth.uid() or public.is_admin());
create policy reminders_select_own on public.reminders
  for select using (user_id = auth.uid() or public.is_admin());
create policy reminders_insert_own on public.reminders
  for insert with check (user_id = auth.uid());
create policy reminders_update_own on public.reminders
  for update using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy reminders_delete_own on public.reminders
  for delete using (user_id = auth.uid() or public.is_admin());
create policy pages_select_all on public.pages
  for select using (auth.uid() is not null);
create policy feature_plans_select_all on public.feature_plans
  for select using (auth.uid() is not null);
create policy client_notifications_select_own on public.client_notifications
  for select using (user_email = (auth.jwt() ->> 'email') or public.is_admin());
alter table public.client_notifications
  drop constraint if exists client_notifications_delivery_status_check;
alter table public.client_notifications
  add constraint client_notifications_delivery_status_check
  check (delivery_status in ('queued', 'sent', 'failed', 'shown-in-inbox', 'scheduled-alarm'));
create table if not exists public.feedback_attachments (
  id text primary key,
  feedback_id bigint not null references public.client_feedback (id) on delete cascade,
  filename text not null,
  mime text not null
    check (mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size integer not null check (size > 0),
  created_at timestamptz not null default now()
);
create index if not exists idx_feedback_attachments_feedback
  on public.feedback_attachments (feedback_id);
alter table public.feedback_attachments enable row level security;
create policy feedback_attachments_select_own on public.feedback_attachments
  for select using (
    exists (
      select 1 from public.client_feedback f
      where f.id = feedback_attachments.feedback_id
        and (f.user_email = (auth.jwt() ->> 'email') or public.is_admin())
    )
  );
create table if not exists public.push_subscriptions (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  user_agent text
);
create index if not exists idx_push_subscriptions_user
  on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy push_subscriptions_select_own on public.push_subscriptions
  for select using (user_id = auth.uid() or public.is_admin());
create policy push_subscriptions_insert_own on public.push_subscriptions
  for insert with check (user_id = auth.uid());
create policy push_subscriptions_update_own on public.push_subscriptions
  for update using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy push_subscriptions_delete_own on public.push_subscriptions
  for delete using (user_id = auth.uid() or public.is_admin());
create table if not exists public.community_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users (id) on delete cascade,
  text text not null check (char_length(text) between 1 and 2000),
  status text not null default 'pending'
    check (status in ('public', 'pending', 'removed')),
  visibility text not null default 'public'
    check (visibility in ('public')),
  like_count integer not null default 0 check (like_count >= 0),
  comment_count integer not null default 0 check (comment_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_community_posts_feed
  on public.community_posts (status, created_at desc, id desc);
create index if not exists idx_community_posts_author
  on public.community_posts (author_id, created_at desc);
alter table public.community_posts enable row level security;
create policy community_posts_select on public.community_posts
  for select using (
    status = 'public'
    or author_id = auth.uid()
    or public.is_admin()
  );
create policy community_posts_insert_own on public.community_posts
  for insert with check (author_id = auth.uid() and status = 'pending');
create policy community_posts_update_own on public.community_posts
  for update using ((author_id = auth.uid() and status = 'pending') or public.is_admin())
  with check ((author_id = auth.uid() and status = 'pending') or public.is_admin());
create policy community_posts_delete_own on public.community_posts
  for delete using (author_id = auth.uid() or public.is_admin());
create table if not exists public.community_media (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.community_posts (id) on delete cascade,
  uploader_id uuid not null references auth.users (id) on delete cascade,
  filename text not null,
  disk_file text,
  storage_path text,
  mime text not null,
  kind text not null check (kind in ('image', 'video')),
  size_bytes integer not null check (size_bytes > 0),
  status text not null default 'pending'
    check (status in ('pending', 'ready', 'quarantined', 'removed')),
  width integer,
  height integer,
  duration_s double precision,
  thumbnail text,
  created_at timestamptz not null default now()
);
create index if not exists idx_community_media_post
  on public.community_media (post_id);
create index if not exists idx_community_media_uploader
  on public.community_media (uploader_id, created_at desc);
alter table public.community_media enable row level security;
create policy community_media_select on public.community_media
  for select using (
    (
      status = 'ready'
      and post_id is not null
      and exists (
        select 1 from public.community_posts p
        where p.id = community_media.post_id and p.status = 'public'
      )
    )
    or uploader_id = auth.uid()
    or public.is_admin()
  );
create policy community_media_insert_own on public.community_media
  for insert with check (uploader_id = auth.uid() and status = 'pending');
create policy community_media_update_own on public.community_media
  for update using ((uploader_id = auth.uid() and status = 'pending') or public.is_admin())
  with check ((uploader_id = auth.uid() and status = 'pending') or public.is_admin());
create policy community_media_delete_own on public.community_media
  for delete using (uploader_id = auth.uid() or public.is_admin());
create table if not exists public.post_likes (
  post_id uuid not null references public.community_posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists idx_post_likes_user
  on public.post_likes (user_id, created_at desc);
alter table public.post_likes enable row level security;
create policy post_likes_select on public.post_likes
  for select using (auth.uid() is not null);
create policy post_likes_insert_own on public.post_likes
  for insert with check (user_id = auth.uid());
create policy post_likes_delete_own on public.post_likes
  for delete using (user_id = auth.uid() or public.is_admin());
create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts (id) on delete cascade,
  author_id uuid not null references auth.users (id) on delete cascade,
  parent_comment_id uuid references public.post_comments (id) on delete cascade,
  text text not null check (char_length(text) between 1 and 1000),
  status text not null default 'public'
    check (status in ('public', 'removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_post_comments_post
  on public.post_comments (post_id, created_at asc, id asc);
alter table public.post_comments enable row level security;
create policy post_comments_select on public.post_comments
  for select using (
    status = 'public'
    or author_id = auth.uid()
    or public.is_admin()
  );
create policy post_comments_insert_own on public.post_comments
  for insert with check (author_id = auth.uid());
create policy post_comments_update_own on public.post_comments
  for update using ((author_id = auth.uid() and status = 'public') or public.is_admin())
  with check ((author_id = auth.uid() and status = 'public') or public.is_admin());
create policy post_comments_delete_own on public.post_comments
  for delete using (author_id = auth.uid() or public.is_admin());
create table if not exists public.post_bookmarks (
  post_id uuid not null references public.community_posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists idx_post_bookmarks_user
  on public.post_bookmarks (user_id, created_at desc);
alter table public.post_bookmarks enable row level security;
create policy post_bookmarks_select_own on public.post_bookmarks
  for select using (user_id = auth.uid() or public.is_admin());
create policy post_bookmarks_insert_own on public.post_bookmarks
  for insert with check (user_id = auth.uid());
create policy post_bookmarks_delete_own on public.post_bookmarks
  for delete using (user_id = auth.uid());
create table if not exists public.post_reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.community_posts (id) on delete set null,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reported_id uuid references auth.users (id) on delete set null,
  reason text not null check (reason in (
    'spam', 'harassment', 'hate', 'violence', 'sexual_content',
    'child_safety', 'self_harm', 'misinformation', 'other'
  )),
  details text check (details is null or char_length(details) <= 1000),
  status text not null default 'open'
    check (status in ('open', 'actioned', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null
);
create index if not exists idx_post_reports_queue
  on public.post_reports (status, reason, created_at asc);
alter table public.post_reports enable row level security;
create policy post_reports_select on public.post_reports
  for select using (reporter_id = auth.uid() or public.is_admin());
create policy post_reports_insert_own on public.post_reports
  for insert with check (reporter_id = auth.uid());
create policy post_reports_update_admin on public.post_reports
  for update using (public.is_admin())
  with check (public.is_admin());
create table if not exists public.moderation_decisions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid references public.post_reports (id) on delete set null,
  post_id uuid references public.community_posts (id) on delete set null,
  admin_id uuid not null references auth.users (id) on delete cascade,
  action text not null check (action in ('approve', 'remove', 'restrict', 'restore', 'dismiss')),
  reason text check (reason is null or char_length(reason) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists idx_moderation_decisions_post
  on public.moderation_decisions (post_id, created_at desc);
alter table public.moderation_decisions enable row level security;
create policy moderation_decisions_select_admin on public.moderation_decisions
  for select using (public.is_admin());
create policy moderation_decisions_insert_admin on public.moderation_decisions
  for insert with check (public.is_admin() and admin_id = auth.uid());
create table if not exists public.verification_badges (
  user_id uuid not null references auth.users (id) on delete cascade,
  granted_by uuid not null references auth.users (id) on delete cascade,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  reason text check (reason is null or char_length(reason) <= 500),
  primary key (user_id, granted_at)
);
create unique index if not exists idx_verification_badges_active
  on public.verification_badges (user_id) where revoked_at is null;
alter table public.verification_badges enable row level security;
create policy verification_badges_select on public.verification_badges
  for select using (auth.uid() is not null);
create table if not exists public.verification_audit (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  admin_id uuid not null references auth.users (id) on delete cascade,
  action text not null check (action in ('grant', 'revoke')),
  reason text check (reason is null or char_length(reason) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists idx_verification_audit_user
  on public.verification_audit (user_id, created_at desc);
alter table public.verification_audit enable row level security;
create policy verification_audit_select_admin on public.verification_audit
  for select using (public.is_admin());
create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create table if not exists public.user_mutes (
  muter_id uuid not null references auth.users (id) on delete cascade,
  muted_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (muter_id, muted_id),
  check (muter_id <> muted_id)
);
alter table public.user_blocks enable row level security;
alter table public.user_mutes enable row level security;
create policy user_blocks_select_own on public.user_blocks
  for select using (blocker_id = auth.uid() or public.is_admin());
create policy user_blocks_insert_own on public.user_blocks
  for insert with check (blocker_id = auth.uid());
create policy user_blocks_delete_own on public.user_blocks
  for delete using (blocker_id = auth.uid());
create policy user_mutes_select_own on public.user_mutes
  for select using (muter_id = auth.uid() or public.is_admin());
create policy user_mutes_insert_own on public.user_mutes
  for insert with check (muter_id = auth.uid());
create policy user_mutes_delete_own on public.user_mutes
  for delete using (muter_id = auth.uid());
create table if not exists public.navigation_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  origin_label text,
  destination_label text,
  destination_lat double precision
    check (destination_lat is null or (destination_lat >= -90 and destination_lat <= 90)),
  destination_lon double precision
    check (destination_lon is null or (destination_lon >= -180 and destination_lon <= 180)),
  distance_m double precision,
  duration_s double precision,
  retention_days integer not null default 0
    check (retention_days >= 0 and retention_days <= 365),
  status text not null default 'active'
    check (status in ('active', 'ended', 'deleted')),
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists idx_navigation_sessions_user
  on public.navigation_sessions (user_id, created_at desc);
alter table public.navigation_sessions enable row level security;
create policy navigation_sessions_select_own on public.navigation_sessions
  for select using (user_id = auth.uid() or public.is_admin());
create policy navigation_sessions_insert_own on public.navigation_sessions
  for insert with check (user_id = auth.uid());
create policy navigation_sessions_update_own on public.navigation_sessions
  for update using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy navigation_sessions_delete_own on public.navigation_sessions
  for delete using (user_id = auth.uid() or public.is_admin());
alter table public.notification_preferences
  add column if not exists social_likes boolean not null default true,
  add column if not exists social_comments boolean not null default true,
  add column if not exists social_moderation boolean not null default true,
  add column if not exists social_badges boolean not null default true,
  add column if not exists social_follows boolean not null default true;
alter table public.client_profiles
  add column if not exists is_seed boolean not null default false;
create policy client_feedback_select_own on public.client_feedback
  for select using (user_email = (auth.jwt() ->> 'email') or public.is_admin());
create policy client_notifications_update_read_own on public.client_notifications
  for update using (user_email = (auth.jwt() ->> 'email') or public.is_admin())
  with check (user_email = (auth.jwt() ->> 'email') or public.is_admin());
create or replace function public.client_notifications_read_mark_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_admin() or current_user = 'postgres' then
    return new;
  end if;
  if new.id is distinct from old.id
    or new.user_email is distinct from old.user_email
    or new.title is distinct from old.title
    or new.body is distinct from old.body
    or new.audience is distinct from old.audience
    or new.delivery_status is distinct from old.delivery_status
    or new.channel is distinct from old.channel
    or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at
    or new.delivered_at is distinct from old.delivered_at
    or new.fire_at is distinct from old.fire_at
    or new.payload_json is distinct from old.payload_json
  then
    raise exception 'client_notifications: non-admin callers may only change read_at';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_client_notifications_read_mark_only on public.client_notifications;
create trigger trg_client_notifications_read_mark_only
  before update on public.client_notifications
  for each row execute function public.client_notifications_read_mark_guard();
create or replace function public.profiles_protected_columns_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_admin() or current_user = 'postgres' then
    return new;
  end if;
  if new.id is distinct from old.id
    or new.email is distinct from old.email
    or new.role is distinct from old.role
    or new.client_uid is distinct from old.client_uid
    or new.status is distinct from old.status
    or new.created_at is distinct from old.created_at
  then
    raise exception 'profiles: non-admin callers may not change id, email, role, client_uid, status or created_at';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_profiles_protected_columns_only on public.profiles;
create trigger trg_profiles_protected_columns_only
  before update on public.profiles
  for each row execute function public.profiles_protected_columns_guard();
create table if not exists public.user_follows (
  follower_id uuid not null references auth.users (id) on delete cascade,
  followed_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  check (follower_id <> followed_id)
);
create index if not exists idx_user_follows_follower
  on public.user_follows (follower_id, created_at desc);
create index if not exists idx_user_follows_followed
  on public.user_follows (followed_id, created_at desc);
alter table public.user_follows enable row level security;
create policy user_follows_select on public.user_follows
  for select using (auth.uid() is not null);
create table if not exists public.moderation_appeals (
  id uuid primary key default gen_random_uuid(),
  decision_id uuid not null references public.moderation_decisions (id) on delete cascade,
  report_id uuid references public.post_reports (id) on delete set null,
  post_id uuid references public.community_posts (id) on delete set null,
  appellant_id uuid not null references auth.users (id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 1000),
  status text not null default 'pending'
    check (status in ('pending', 'upheld', 'overturned')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null,
  resolution_reason text check (resolution_reason is null or char_length(resolution_reason) <= 1000),
  unique (decision_id)
);
create index if not exists idx_moderation_appeals_status
  on public.moderation_appeals (status, created_at asc);
create index if not exists idx_moderation_appeals_appellant
  on public.moderation_appeals (appellant_id, created_at desc);
create index if not exists idx_moderation_appeals_decision
  on public.moderation_appeals (decision_id);
alter table public.moderation_appeals enable row level security;
create policy moderation_appeals_select_own on public.moderation_appeals
  for select using (appellant_id = auth.uid() or public.is_admin());
update public.plans set uploads_per_day = 5 where id = 'basic' and uploads_per_day is null;
update public.plans set uploads_per_day = 10 where id = 'standard' and uploads_per_day is null;
update public.plans set uploads_per_day = 15 where id = 'premium' and uploads_per_day is null;
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on all tables in schema public to anon;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;