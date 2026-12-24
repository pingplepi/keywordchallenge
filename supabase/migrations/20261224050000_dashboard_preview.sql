create or replace function public.keyon_dashboard_recommendations(p_influencer_id text,p_field text,p_force boolean default false)
returns jsonb language plpgsql security invoker set search_path='' set jit=off as $$
declare uid uuid:=auth.uid(); sig jsonb; answer jsonb; started timestamptz:=clock_timestamp();
begin
 if keychallenge_membership_private.influencer_access() is not true then
   return public.keyon_dashboard_summary(p_influencer_id,p_field);
 end if;
 select jsonb_build_array(p.id,p.updated_at,p_field,(select catalog_id from public.keychallenge_catalog_publication),
    (started at time zone 'Asia/Seoul')::date) into sig
 from public.keychallenge_profiles p where p.user_id=uid and p.influencer_id=p_influencer_id;
 if sig is null then raise exception '인플홈을 먼저 수집해 주세요.'; end if;
 if not p_force then
   select result into answer from keychallenge_membership_private.strategy_cache
   where user_id=uid and signature=sig and computed_at>started-interval '30 minutes';
   if found then return answer; end if;
 end if;
 answer:=keychallenge_membership_private.keychallenge_strategy(p_influencer_id,p_field);
 insert into keychallenge_membership_private.strategy_cache as saved values(uid,sig,started,answer)
 on conflict(user_id) do update set signature=excluded.signature,computed_at=excluded.computed_at,result=excluded.result
 where saved.computed_at<excluded.computed_at;
 return answer;
end $$;
revoke all on function public.keyon_dashboard_recommendations(text,text,boolean) from public,anon;
grant execute on function public.keyon_dashboard_recommendations(text,text,boolean) to authenticated;

-- A stale result is only a preview for the same profile version, catalog and Korean day.
create function public.keyon_dashboard_preview(p_influencer_id text,p_field text)
returns jsonb language plpgsql stable security invoker set search_path='' set jit=off as $$
declare uid uuid:=auth.uid(); preview jsonb;
begin
 if keychallenge_membership_private.influencer_access() is not true then
   return jsonb_build_object('result',public.keyon_dashboard_summary(p_influencer_id,p_field),'refresh',false);
 end if;
 select jsonb_build_object('result',c.result,'refresh',c.computed_at<=now()-interval '30 minutes')
 into preview
 from keychallenge_membership_private.strategy_cache c
 join public.keychallenge_profiles p on p.user_id=c.user_id
 where c.user_id=uid and p.influencer_id=p_influencer_id
 and c.signature=jsonb_build_array(p.id,p.updated_at,p_field,
   (select catalog_id from public.keychallenge_catalog_publication),(now() at time zone 'Asia/Seoul')::date);
 return preview;
end $$;
revoke all on function public.keyon_dashboard_preview(text,text) from public,anon;
grant execute on function public.keyon_dashboard_preview(text,text) to authenticated;
