create function keychallenge_membership_private.paid_for(member_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from public.keychallenge_admins where user_id=member_id)
 or exists(select from keychallenge_membership_private.accounts
 where user_id=member_id and keychallenge_membership_private.effective_tier(tier,starts_on,expires_on) in ('blogger','influencer'))
$$;
revoke all on function keychallenge_membership_private.paid_for(uuid) from public;
grant execute on function keychallenge_membership_private.paid_for(uuid) to authenticated,service_role;
create function public.keyon_paid_access() returns boolean language sql stable set search_path='' as $$
 select keychallenge_membership_private.paid_for(auth.uid())
$$;
revoke all on function public.keyon_paid_access() from public;
grant execute on function public.keyon_paid_access() to authenticated,service_role;

-- Keep each original implementation and its ownership checks in an unexposed schema.
do $migration$
declare f record; call_sql text; gate text; args text; signature text;
begin
 for f in select p.*,pg_get_function_arguments(p.oid) declaration,oidvectortypes(p.proargtypes) types,
 has_function_privilege('authenticated',p.oid,'execute') member_callable
 from pg_proc p where pronamespace='public'::regnamespace and proname ~
 '^keychallenge_(strategy|detailed_keywords|keyword_history|blogger_attack_for_field|blogger_discovery(_for_field|_fresh|_fresh_for_field)?|(blogger_)?keyword_opportunities(_page)?|personalized_keywords|personalized_keyword_batch|keyword_competition_reserve)$'
 loop
  signature:=format('public.%I(%s)',f.proname,f.types);
  execute format('alter function %s set schema keychallenge_membership_private',signature);
  select string_agg('$'||i,',') into args from generate_series(1,f.pronargs) i;
  call_sql:=format('keychallenge_membership_private.%I(%s)',f.proname,coalesce(args,''));
  gate:='public.keyon_paid_access()';
  if f.proname='keychallenge_keyword_competition_reserve' then gate:='keychallenge_membership_private.paid_for($1)'; end if;
  execute format('create function public.%I(%s) returns jsonb language plpgsql set search_path='''' as %L',f.proname,f.declaration,
   'begin if '||gate||' then return '||call_sql||'; end if; '||
   case f.proname when 'keychallenge_strategy' then
    'return (select jsonb_object_agg(key,value) from jsonb_each('||call_sql||') where key in (''total'',''joined'',''top3'',''near'',''total_all'',''field'',''collected_at'')) || jsonb_build_object(''locked'',true);'
   when 'keychallenge_blogger_discovery_fresh_for_field' then
    'return jsonb_build_object(''locked'',true,''saved_count'',(select count(*) from public.keychallenge_blog_keywords where user_id=auth.uid() and not archived));'
   else 'raise exception using errcode=''42501'',message=''유료 등급에서 이용할 수 있습니다.'';' end||' end');
  execute format('revoke all on function %s from public,anon,authenticated',signature);
  execute format('grant execute on function %s to service_role',signature);
  if f.member_callable then execute format('grant execute on function %s to authenticated',signature); end if;
 end loop;
end
$migration$;
