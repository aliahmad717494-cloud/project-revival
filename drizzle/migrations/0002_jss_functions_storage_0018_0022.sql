create or replace function public.search_public_profiles(p_query text, p_limit integer default 20, p_offset integer default 0)
returns table (username text, display_name text, photo_url text, created_at timestamptz, status text, verified boolean)
language sql stable security definer set search_path = public as $$
  select up.username, up.display_name, up.photo_url, up.created_at, coalesce(p.status, 'active'),
    exists (select 1 from public.verification_badges vb where vb.user_id = up.user_id and vb.revoked_at is null)
  from public.user_profiles up
  left join public.profiles p on p.id = up.user_id
  left join public.client_profiles cp on cp.user_id = up.user_id
  where nullif(btrim(coalesce(p_query, '')), '') is not null
    and up.visibility = 'public'
    and up.username is not null
    and coalesce(cp.is_seed, false) = false
    and (
      up.username ilike '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%' escape '\'
      or up.display_name ilike '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%' escape '\'
    )
  order by up.username asc
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke execute on function public.search_public_profiles(text, integer, integer) from public;
grant execute on function public.search_public_profiles(text, integer, integer) to anon, authenticated;
create or replace function public.grant_blue_tick(p_user_id uuid, p_reason text default null)
returns public.verification_badges
language plpgsql security definer set search_path = public as $$
declare
  v_badge public.verification_badges;
  v_email text;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = 'P0001'; end if;
  if p_reason is not null and char_length(p_reason) > 500 then raise exception 'reason_too_long' using errcode = 'P0001'; end if;
  if p_user_id is null then raise exception 'user_not_found' using errcode = 'P0001'; end if;
  select u.email into v_email from auth.users u where u.id = p_user_id;
  if v_email is null and not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'user_not_found' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_user_id::text));
  if exists (select 1 from public.verification_badges vb where vb.user_id = p_user_id and vb.revoked_at is null) then
    raise exception 'already_verified' using errcode = 'P0001';
  end if;
  begin
    insert into public.verification_badges (user_id, granted_by, reason)
    values (p_user_id, auth.uid(), p_reason) returning * into v_badge;
  exception when unique_violation then
    raise exception 'already_verified' using errcode = 'P0001';
  end;
  insert into public.verification_audit (user_id, admin_id, action, reason) values (p_user_id, auth.uid(), 'grant', p_reason);
  if v_email is not null then
    insert into public.client_notifications (user_email, title, body)
    values (v_email, 'Blue Tick verified', 'Your profile has been verified with a Blue Tick.');
  end if;
  return v_badge;
end;
$$;
create or replace function public.revoke_blue_tick(p_user_id uuid, p_reason text default null)
returns public.verification_badges
language plpgsql security definer set search_path = public as $$
declare
  v_badge public.verification_badges;
  v_email text;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = 'P0001'; end if;
  if p_reason is not null and char_length(p_reason) > 500 then raise exception 'reason_too_long' using errcode = 'P0001'; end if;
  if p_user_id is null then raise exception 'user_not_found' using errcode = 'P0001'; end if;
  select u.email into v_email from auth.users u where u.id = p_user_id;
  if v_email is null and not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'user_not_found' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_user_id::text));
  select vb.* into v_badge from public.verification_badges vb where vb.user_id = p_user_id and vb.revoked_at is null;
  if v_badge.user_id is null then raise exception 'not_verified' using errcode = 'P0001'; end if;
  update public.verification_badges vb set revoked_at = now()
  where vb.user_id = p_user_id and vb.granted_at = v_badge.granted_at returning * into v_badge;
  insert into public.verification_audit (user_id, admin_id, action, reason) values (p_user_id, auth.uid(), 'revoke', p_reason);
  if v_email is not null then
    insert into public.client_notifications (user_email, title, body)
    values (v_email, 'Blue Tick removed', 'The Blue Tick verification on your profile has been removed.');
  end if;
  return v_badge;
end;
$$;
revoke execute on function public.grant_blue_tick(uuid, text) from public, anon;
revoke execute on function public.revoke_blue_tick(uuid, text) from public, anon;
grant execute on function public.grant_blue_tick(uuid, text) to authenticated;
grant execute on function public.revoke_blue_tick(uuid, text) to authenticated;
create policy profile_photos_select_own_admin on storage.objects for select using (
  bucket_id = 'profile-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy profile_photos_insert_own on storage.objects for insert with check (
  bucket_id = 'profile-photos' and auth.uid() is not null and (storage.foldername(name))[1] = auth.uid()::text
  and name ~ '^[^/]+/photo\.(jpg|jpeg|png|webp)$');
create policy profile_photos_update_own_admin on storage.objects for update using (
  bucket_id = 'profile-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()))
  with check (bucket_id = 'profile-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  and name ~ '^[^/]+/photo\.(jpg|jpeg|png|webp)$');
create policy profile_photos_delete_own_admin on storage.objects for delete using (
  bucket_id = 'profile-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy cover_photos_select_own_admin on storage.objects for select using (
  bucket_id = 'cover-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy cover_photos_insert_own on storage.objects for insert with check (
  bucket_id = 'cover-photos' and auth.uid() is not null and (storage.foldername(name))[1] = auth.uid()::text
  and name ~ '^[^/]+/cover\.(jpg|jpeg|png|webp)$');
create policy cover_photos_update_own_admin on storage.objects for update using (
  bucket_id = 'cover-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()))
  with check (bucket_id = 'cover-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  and name ~ '^[^/]+/cover\.(jpg|jpeg|png|webp)$');
create policy cover_photos_delete_own_admin on storage.objects for delete using (
  bucket_id = 'cover-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy community_images_select on storage.objects for select using (
  bucket_id = 'community-images' and (
    exists (select 1 from public.community_media m
      where (storage.foldername(name))[1] = m.id::text
        and (m.storage_path = name or name = m.id::text || '/thumb.jpg')
        and m.status = 'ready' and m.post_id is not null
        and exists (select 1 from public.community_posts p where p.id = m.post_id and p.status = 'public'))
    or exists (select 1 from public.community_media m
      where (storage.foldername(name))[1] = m.id::text
        and (m.storage_path = name or name = m.id::text || '/thumb.jpg')
        and m.uploader_id = auth.uid() and m.status in ('pending', 'ready'))
    or (public.is_admin() and exists (select 1 from public.community_media m
      where (storage.foldername(name))[1] = m.id::text
        and (m.storage_path = name or name = m.id::text || '/thumb.jpg')
        and m.status in ('pending', 'ready')))));
create policy community_images_insert_own_pending on storage.objects for insert with check (
  bucket_id = 'community-images' and auth.uid() is not null and exists (
    select 1 from public.community_media m where (storage.foldername(name))[1] = m.id::text
      and m.storage_path = name and m.uploader_id = auth.uid() and m.status = 'pending' and m.kind = 'image'));
create policy community_images_update_own_admin on storage.objects for update using (
  bucket_id = 'community-images' and (
    exists (select 1 from public.community_media m where (storage.foldername(name))[1] = m.id::text
      and m.storage_path = name and m.uploader_id = auth.uid() and m.status = 'pending')
    or (public.is_admin() and exists (select 1 from public.community_media m where (storage.foldername(name))[1] = m.id::text
      and m.storage_path = name and m.status = 'pending'))))
  with check (
  bucket_id = 'community-images' and (
    exists (select 1 from public.community_media m where (storage.foldername(name))[1] = m.id::text
      and m.storage_path = name and m.uploader_id = auth.uid() and m.status = 'pending')
    or (public.is_admin() and exists (select 1 from public.community_media m where (storage.foldername(name))[1] = m.id::text
      and m.storage_path = name and m.status = 'pending'))));
create policy community_images_delete_own_admin on storage.objects for delete using (
  bucket_id = 'community-images' and (
    exists (select 1 from public.community_media m where (storage.foldername(name))[1] = m.id::text
      and (m.storage_path = name or name = m.id::text || '/thumb.jpg')
      and m.uploader_id = auth.uid() and m.status in ('pending', 'ready'))
    or (public.is_admin() and exists (select 1 from public.community_media m where (storage.foldername(name))[1] = m.id::text
      and (m.storage_path = name or name = m.id::text || '/thumb.jpg') and m.status in ('pending', 'ready')))));
create policy community_videos_select on storage.objects for select using (
  bucket_id = 'community-videos' and (
    exists (select 1 from public.community_media m
      where (storage.foldername(name))[1] = m.id::text and m.storage_path = name
        and m.status = 'ready' and m.post_id is not null
        and exists (select 1 from public.community_posts p where p.id = m.post_id and p.status = 'public'))
    or exists (select 1 from public.community_media m
      where (storage.foldername(name))[1] = m.id::text and m.storage_path = name
        and m.uploader_id = auth.uid() and m.status in ('pending', 'ready'))
    or (public.is_admin() and exists (select 1 from public.community_media m
      where (storage.foldername(name))[1] = m.id::text and m.storage_path = name
        and m.status in ('pending', 'ready')))));
create policy community_videos_insert_own_pending on storage.objects for insert with check (
  bucket_id = 'community-videos' and auth.uid() is not null and exists (
    select 1 from public.community_media m where (storage.foldername(name))[1] = m.id::text
      and m.storage_path = name and m.uploader_id = auth.uid() and m.status = 'pending' and m.kind = 'video'));
create policy community_videos_update_own_admin on storage.objects for update using (
  bucket_id = 'community-videos' and (
    exists (select 1 from public.community_media m where (storage.foldername(name))[1] = m.id::text
      and m.storage_path = name and m.uploader_id = auth.uid() and m.status = 'pending')
    or (public.is_admin() and exists (select 1 from public.community_media m where (storage.foldername(name))[1] = m.id::text
      and m.storage_path = name and m.status = 'pending'))))
  with check (
  bucket_id = 'community-videos' and (
    exists (select 1 from public.community_media m where (storage.foldername(name))[1] = m.id::text
      and m.storage_path = name and m.uploader_id = auth.uid() and m.status = 'pending')
    or (public.is_admin() and exists (select 1 from public.community_media m where (storage.foldername(name))[1] = m.id::text
      and m.storage_path = name and m.status = 'pending'))));
create policy community_videos_delete_own_admin on storage.objects for delete using (
  bucket_id = 'community-videos' and (
    exists (select 1 from public.community_media m where (storage.foldername(name))[1] = m.id::text
      and m.storage_path = name and m.uploader_id = auth.uid() and m.status in ('pending', 'ready'))
    or (public.is_admin() and exists (select 1 from public.community_media m where (storage.foldername(name))[1] = m.id::text
      and m.storage_path = name and m.status in ('pending', 'ready')))));
revoke execute on function public.effective_api_call_limit(uuid) from public, anon, authenticated;
revoke execute on function public.reserve_api_call(uuid, text) from public, anon, authenticated;
revoke execute on function public.effective_free_feature_limit(uuid, text) from public, anon, authenticated;
revoke execute on function public.reserve_free_feature_use(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.referral_balance(uuid) from public, anon, authenticated;
revoke execute on function public.spend_referral_credit(uuid, bigint) from public, anon, authenticated;
revoke execute on function public.activate_referral(uuid) from public, anon, authenticated;
revoke execute on function public.record_referral_join(text, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.record_cmc_slot_usage(integer, text) from public, anon, authenticated;
revoke execute on function public.next_client_uid() from public, anon, authenticated;
revoke execute on function public.record_counted_chat(uuid, text, text, text, text, text, text, text, text, integer, boolean) from public, anon, authenticated;
grant execute on function public.effective_api_call_limit(uuid) to service_role;
grant execute on function public.reserve_api_call(uuid, text) to service_role;
grant execute on function public.effective_free_feature_limit(uuid, text) to service_role;
grant execute on function public.reserve_free_feature_use(uuid, text, text) to service_role;
grant execute on function public.referral_balance(uuid) to service_role;
grant execute on function public.spend_referral_credit(uuid, bigint) to service_role;
grant execute on function public.activate_referral(uuid) to service_role;
grant execute on function public.record_referral_join(text, uuid, text, text) to service_role;
grant execute on function public.record_cmc_slot_usage(integer, text) to service_role;
grant execute on function public.next_client_uid() to service_role;
grant execute on function public.record_counted_chat(uuid, text, text, text, text, text, text, text, text, integer, boolean) to service_role;
create or replace function public.follow_user(p_followed_id uuid)
returns table (followed boolean, created boolean, follower_count bigint, following_count bigint)
language plpgsql security definer set search_path = public as $$
declare
  v_caller uuid := auth.uid();
  v_email text;
  v_username text;
  v_created boolean := false;
  v_notify boolean := true;
begin
  if v_caller is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  if p_followed_id is null then raise exception 'user_not_found' using errcode = 'P0001'; end if;
  if p_followed_id = v_caller then raise exception 'cannot_follow_self' using errcode = 'P0001'; end if;
  select u.email into v_email from auth.users u where u.id = p_followed_id;
  if v_email is null and not exists (select 1 from auth.users u where u.id = p_followed_id) then
    raise exception 'user_not_found' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext(least(v_caller, p_followed_id)::text || ':' || greatest(v_caller, p_followed_id)::text));
  if exists (select 1 from public.user_blocks b
    where (b.blocker_id = v_caller and b.blocked_id = p_followed_id) or (b.blocker_id = p_followed_id and b.blocked_id = v_caller)) then
    raise exception 'blocked' using errcode = 'P0001';
  end if;
  insert into public.user_follows (follower_id, followed_id) values (v_caller, p_followed_id)
  on conflict (follower_id, followed_id) do nothing returning true into v_created;
  v_created := coalesce(v_created, false);
  if v_created then
    select np.social_follows into v_notify from public.notification_preferences np where np.user_id = p_followed_id;
    v_notify := coalesce(v_notify, true);
    if v_notify and not exists (select 1 from public.user_mutes m where m.muter_id = p_followed_id and m.muted_id = v_caller) then
      select up.username into v_username from public.user_profiles up where up.user_id = v_caller;
      insert into public.client_notifications (user_email, title, body)
      values (v_email, 'New follower', coalesce(v_username, 'Someone') || ' started following you.');
    end if;
  end if;
  return query select true, v_created,
    (select count(*) from public.user_follows f where f.followed_id = p_followed_id),
    (select count(*) from public.user_follows f where f.follower_id = p_followed_id);
end;
$$;
create or replace function public.unfollow_user(p_followed_id uuid)
returns table (followed boolean, created boolean, follower_count bigint, following_count bigint)
language plpgsql security definer set search_path = public as $$
declare
  v_caller uuid := auth.uid();
begin
  if v_caller is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  if p_followed_id is null then raise exception 'user_not_found' using errcode = 'P0001'; end if;
  if p_followed_id = v_caller then raise exception 'cannot_follow_self' using errcode = 'P0001'; end if;
  if not exists (select 1 from auth.users u where u.id = p_followed_id) then raise exception 'user_not_found' using errcode = 'P0001'; end if;
  delete from public.user_follows where follower_id = v_caller and followed_id = p_followed_id;
  return query select false, false,
    (select count(*) from public.user_follows f where f.followed_id = p_followed_id),
    (select count(*) from public.user_follows f where f.follower_id = p_followed_id);
end;
$$;
revoke execute on function public.follow_user(uuid) from public, anon;
revoke execute on function public.unfollow_user(uuid) from public, anon;
grant execute on function public.follow_user(uuid) to authenticated;
grant execute on function public.unfollow_user(uuid) to authenticated;
create or replace function public.submit_moderation_appeal(p_decision_id uuid, p_reason text)
returns public.moderation_appeals
language plpgsql security definer set search_path = public as $$
declare
  v_caller uuid := auth.uid();
  v_decision public.moderation_decisions;
  v_author uuid;
  v_appeal public.moderation_appeals;
begin
  if v_caller is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  if p_reason is null or btrim(p_reason) = '' or char_length(p_reason) > 1000 then raise exception 'invalid_reason' using errcode = 'P0001'; end if;
  if (select count(*) from public.moderation_appeals a where a.appellant_id = v_caller and a.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  select d.* into v_decision from public.moderation_decisions d where d.id = p_decision_id;
  if v_decision.id is null then raise exception 'decision_not_found' using errcode = 'P0001'; end if;
  if v_decision.action not in ('remove', 'restrict') then raise exception 'not_appealable' using errcode = 'P0001'; end if;
  if v_decision.post_id is null then raise exception 'not_appealable' using errcode = 'P0001'; end if;
  select p.author_id into v_author from public.community_posts p where p.id = v_decision.post_id;
  if v_author is null then raise exception 'not_appealable' using errcode = 'P0001'; end if;
  if v_author <> v_caller then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if exists (select 1 from public.moderation_appeals a where a.decision_id = p_decision_id) then raise exception 'already_appealed' using errcode = 'P0001'; end if;
  begin
    insert into public.moderation_appeals (decision_id, report_id, post_id, appellant_id, reason)
    values (v_decision.id, v_decision.report_id, v_decision.post_id, v_caller, btrim(p_reason)) returning * into v_appeal;
  exception when unique_violation then
    raise exception 'already_appealed' using errcode = 'P0001';
  end;
  return v_appeal;
end;
$$;
create or replace function public.decide_moderation_appeal(p_appeal_id uuid, p_outcome text, p_resolution_reason text default null)
returns public.moderation_appeals
language plpgsql security definer set search_path = public as $$
declare
  v_caller uuid := auth.uid();
  v_appeal public.moderation_appeals;
  v_email text;
begin
  if v_caller is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  if not public.is_admin() then raise exception 'admin_only' using errcode = 'P0001'; end if;
  if p_outcome not in ('uphold', 'overturn') then raise exception 'invalid_outcome' using errcode = 'P0001'; end if;
  if p_resolution_reason is not null and char_length(p_resolution_reason) > 1000 then raise exception 'invalid_reason' using errcode = 'P0001'; end if;
  select a.* into v_appeal from public.moderation_appeals a where a.id = p_appeal_id for update;
  if v_appeal.id is null then raise exception 'appeal_not_found' using errcode = 'P0001'; end if;
  if v_appeal.status <> 'pending' then raise exception 'already_decided' using errcode = 'P0001'; end if;
  if p_outcome = 'overturn' then
    if exists (select 1 from public.community_media m where m.post_id = v_appeal.post_id and m.status = 'quarantined') then
      raise exception 'overturn_blocked' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.post_reports r where r.post_id = v_appeal.post_id and r.reason = 'child_safety' and r.status = 'open'
      and (v_appeal.report_id is null or r.id <> v_appeal.report_id)) then
      raise exception 'overturn_blocked' using errcode = 'P0001';
    end if;
    update public.community_posts p set status = 'public' where p.id = v_appeal.post_id and p.status in ('pending', 'removed');
    insert into public.moderation_decisions (report_id, post_id, admin_id, action, reason)
    values (v_appeal.report_id, v_appeal.post_id, v_caller, 'restore', p_resolution_reason);
  end if;
  update public.moderation_appeals a
    set status = case when p_outcome = 'uphold' then 'upheld' else 'overturned' end,
        resolved_at = now(), resolved_by = v_caller, resolution_reason = p_resolution_reason
    where a.id = v_appeal.id returning * into v_appeal;
  insert into public.admin_audit_log (actor, action, target, result) values (v_caller::text, 'moderation.appeal.' || p_outcome, v_appeal.id::text, 'ok');
  select u.email into v_email from auth.users u where u.id = v_appeal.appellant_id;
  if v_email is not null then
    insert into public.client_notifications (user_email, title, body)
    values (v_email, 'Appeal decided', case when p_outcome = 'uphold'
      then 'Your moderation appeal was reviewed and the original decision stands.'
      else 'Your moderation appeal was successful and your post was restored.' end);
  end if;
  return v_appeal;
end;
$$;
revoke execute on function public.submit_moderation_appeal(uuid, text) from public, anon;
revoke execute on function public.decide_moderation_appeal(uuid, text, text) from public, anon;
grant execute on function public.submit_moderation_appeal(uuid, text) to authenticated;
grant execute on function public.decide_moderation_appeal(uuid, text, text) to authenticated;