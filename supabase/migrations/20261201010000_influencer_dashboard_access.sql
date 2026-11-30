create function keychallenge_membership_private.influencer_access() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from public.keychallenge_admins where user_id=auth.uid())
 or exists(select from keychallenge_membership_private.accounts where user_id=auth.uid()
 and keychallenge_membership_private.effective_tier(tier,starts_on,expires_on)='influencer')
$$;
revoke all on function keychallenge_membership_private.influencer_access() from public;
grant execute on function keychallenge_membership_private.influencer_access() to authenticated,service_role;

-- The summary still needs the raw rows internally. Keep them outside the public API.
alter function public.keychallenge_dashboard_rows(text,text) set schema keychallenge_membership_private;
do $$
declare fn regprocedure; definition text;
begin
 foreach fn in array array[
 'keychallenge_membership_private.keychallenge_strategy(text,text)'::regprocedure,
 'keychallenge_membership_private.keychallenge_detailed_keywords(text,jsonb)'::regprocedure]
 loop
  execute replace(pg_get_functiondef(fn),'public.keychallenge_dashboard_rows','keychallenge_membership_private.keychallenge_dashboard_rows');
 end loop;
 foreach fn in array array[
 'public.keychallenge_strategy(text,text)'::regprocedure,
 'public.keychallenge_detailed_keywords(text,jsonb)'::regprocedure,
 'public.keychallenge_keyword_history(text,text)'::regprocedure,
 'public.keychallenge_keyword_opportunities(text,text)'::regprocedure,
 'public.keychallenge_keyword_opportunities_page(text,text,text,integer,boolean)'::regprocedure]
 loop
  definition:=pg_get_functiondef(fn);
  if position('public.keyon_paid_access()' in definition)=0 then raise exception 'Unexpected access check in %',fn; end if;
  execute replace(replace(definition,'public.keyon_paid_access()','keychallenge_membership_private.influencer_access()'),
    '유료 등급에서 이용할 수 있습니다.','인플루언서 등급에서 이용할 수 있습니다.');
 end loop;
end $$;
