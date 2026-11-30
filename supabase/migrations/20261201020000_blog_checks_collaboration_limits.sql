create function keychallenge_membership_private.blog_check_limit(member_id uuid) returns integer
language sql stable security definer set search_path='' as $$
 select case when exists(select from public.keychallenge_admins where user_id=member_id) then null
 when keychallenge_membership_private.paid_for(member_id) then 6 else 3 end
$$;
revoke all on function keychallenge_membership_private.blog_check_limit(uuid) from public;
grant execute on function keychallenge_membership_private.blog_check_limit(uuid) to authenticated,service_role;
alter table public.keychallenge_blog_check_usage drop constraint keychallenge_blog_check_usage_checks_check;
alter table public.keychallenge_blog_check_usage add check(checks>=0);

do $$
declare body text; original text; fn regprocedure;
begin
 foreach fn in array array[
 'keychallenge_private.request_blog_search()'::regprocedure,
 'public.keychallenge_blog_search_worker(text,uuid,uuid,uuid,jsonb)'::regprocedure,
 'public.keychallenge_blog_dashboard(text,text,integer)'::regprocedure]
 loop
  original:=pg_get_functiondef(fn);
  body:=replace(original,'coalesce(used,0)>=3','coalesce(used,0)>=keychallenge_membership_private.blog_check_limit(uid)');
  body:=replace(body,'used>=3','used>=keychallenge_membership_private.blog_check_limit(j.user_id)');
  body:=replace(body,'''daily_limit'',3','''daily_limit'',keychallenge_membership_private.blog_check_limit(uid)');
  body:=replace(body,'''daily_check_limit'',3','''daily_check_limit'',keychallenge_membership_private.blog_check_limit(auth.uid())');
  if body=original then raise exception 'Unexpected quota definition for %',fn; end if;
  execute replace(body,'오늘의 검색 점검 3회를 모두 사용했습니다.','오늘의 검색 점검 한도를 모두 사용했습니다.');
 end loop;
end $$;

create function keyon_collab_private.enforce_active_limit() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.deleted_at is not null or new.status in ('completed','cancelled') then return new; end if;
 if tg_op='UPDATE' then
  if old.user_id=new.user_id and old.deleted_at is null and old.status not in ('completed','cancelled') then return new; end if;
 end if;
 if keychallenge_membership_private.paid_for(new.user_id) then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('keyon-collab-limit:'||new.user_id,0));
 if (select count(*) from public.keyon_collaborations where user_id=new.user_id
 and deleted_at is null and status not in ('completed','cancelled'))>=5 then
  raise exception '무료 등급은 진행 중인 협업을 최대 5건까지 관리할 수 있습니다.';
 end if;
 return new;
end $$;
revoke all on function keyon_collab_private.enforce_active_limit() from public;
create trigger enforce_active_collaboration_limit before insert or update on public.keyon_collaborations
for each row execute function keyon_collab_private.enforce_active_limit();
