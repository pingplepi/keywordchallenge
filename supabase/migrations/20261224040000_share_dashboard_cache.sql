-- Already-open tabs still call this endpoint. Use the same entitlement check
-- and profile/catalog-scoped cache as the current dashboard.
create or replace function public.keychallenge_strategy(p_influencer_id text,p_field text default '__mine__')
returns jsonb language plpgsql security invoker set search_path='' set jit=off as $$
begin
 return public.keyon_dashboard_recommendations(p_influencer_id,p_field,false);
end $$;
