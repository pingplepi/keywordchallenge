alter function public.keychallenge_strategy(text,text) set jit=off;
alter function public.keychallenge_blogger_discovery_fresh_for_field(text,boolean) set jit=off;
alter function public.keychallenge_blogger_attack_for_field(text) set jit=off;

create function public.keyon_dashboard_summary(p_influencer_id text,p_field text)
returns jsonb language plpgsql stable security invoker set search_path='' set jit=off as $$
declare result jsonb; profile_data jsonb; selected_field text:=p_field;
begin
 if auth.uid() is null then raise exception '로그인이 필요합니다.'; end if;
 if p_influencer_id is null then
   return jsonb_build_object('saved_count',(select count(*) from public.keychallenge_blog_keywords
     where user_id=(select auth.uid()) and not archived));
 end if;
 select payload into profile_data from public.keychallenge_profiles
 where user_id=(select auth.uid()) and influencer_id=p_influencer_id;
 if not found then raise exception '인플홈을 먼저 수집해 주세요.'; end if;
 if selected_field='__mine__' then
   select k.field into selected_field from public.keychallenge_catalog_items k
   where k.catalog_id=(select catalog_id from public.keychallenge_catalog_publication)
   and k.category_id=(select x->>'categoryId' from jsonb_array_elements(profile_data->'items') x
      group by 1 order by count(*) desc limit 1) limit 1;
   selected_field:=coalesce(selected_field,'');
 end if;
 with own as materialized (
   select distinct on(item->>'id') item->>'id' as keyword_id,public.keychallenge_int(item->>'rank') as ranking
   from jsonb_array_elements(profile_data->'items') with ordinality x(item,pos)
   where item->>'id' is not null order by item->>'id',pos desc
 )
 select jsonb_build_object('total',count(*),'joined',count(o.keyword_id),
   'top3',count(*) filter(where ranking between 1 and 3),
   'near',count(*) filter(where ranking between 4 and 10),
   'field',selected_field,'collected_at',profile_data->>'collectedAt',
   'total_all',(select expected_count from public.keychallenge_catalogs
     where id=(select catalog_id from public.keychallenge_catalog_publication)),
   'locked',not keychallenge_membership_private.influencer_access())
 into result from public.keychallenge_catalog_items k left join own o using(keyword_id)
 where k.catalog_id=(select catalog_id from public.keychallenge_catalog_publication)
 and (selected_field='' or k.field=selected_field);
 return result;
end $$;
revoke all on function public.keyon_dashboard_summary(text,text) from public,anon;
grant execute on function public.keyon_dashboard_summary(text,text) to authenticated;
create or replace function public.keychallenge_strategy(p_influencer_id text,p_field text default '__mine__')
returns jsonb language plpgsql security invoker set search_path='' set jit=off as $$
begin
 if keychallenge_membership_private.influencer_access() then
   return keychallenge_membership_private.keychallenge_strategy(p_influencer_id,p_field);
 end if;
 return public.keyon_dashboard_summary(p_influencer_id,p_field);
end $$;
