-- Align Keyon's application budget with the operator's 31-day cap.
alter table public.keychallenge_blog_search_status alter column monthly_limit set default 155000;
update public.keychallenge_blog_search_status set monthly_limit=least(monthly_limit,155000) where singleton;
alter table public.keychallenge_blog_search_status add constraint keyon_hub_monthly_max check (monthly_limit<=155000);
