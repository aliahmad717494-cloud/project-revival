drop policy if exists post_likes_select on public.post_likes;
create policy post_likes_select on public.post_likes for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists user_follows_select on public.user_follows;
create policy user_follows_select on public.user_follows for select to authenticated
  using (follower_id = (select auth.uid()) or followed_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists verification_badges_select on public.verification_badges;
create policy verification_badges_select on public.verification_badges for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));