-- Run in an isolated test database. Roll back all simulated usage.
begin;

do $test$
declare b jsonb; d date:=(now() at time zone 'Asia/Seoul')::date;
begin
 update public.keychallenge_blog_search_status set configured=true,enabled=true,provider_limits_confirmed=true,
 free_confirmed_until=now()-interval '1 day',blocked_until=null,search_call_times='{}' where singleton;
 insert into public.keychallenge_blog_search_usage(usage_day,calls) values(d,1) on conflict(usage_day) do update set calls=1;
 for i in 1..20 loop
 b:=keychallenge_private.blog_search_budget('reserve');
 if (b->>'valid_before')::timestamptz<=clock_timestamp() then raise exception 'expired reservation'; end if;
 if b->>'allowed' is distinct from 'true' then raise exception 'unexpected denial %',i; end if;
 end loop;
 if keychallenge_private.blog_search_budget('reserve')->>'reason' is distinct from 'second_limit' then raise exception 'burst'; end if;
 if (select calls from public.keychallenge_blog_search_usage where usage_day=d)<>21 then raise exception 'count';end if;
 update public.keychallenge_blog_search_status set search_call_times=array_fill(now()-interval '2 seconds',array[20]) where singleton;
 update public.keychallenge_blog_search_usage set calls=4999 where usage_day=d;
 if keychallenge_private.blog_search_budget('reserve')->>'daily_used' is distinct from '5000' then raise exception '5000';end if;
 if keychallenge_private.blog_search_budget('reserve')->>'reason' is distinct from 'daily_limit' then raise exception '5001';end if;
 update public.keychallenge_blog_search_status set blocked_until=null,enabled=false where singleton;
 if keychallenge_private.blog_search_budget('reserve')->>'reason' is distinct from 'paused' then raise exception 'pause';end if;
 update public.keychallenge_blog_search_status set enabled=true,provider_limits_confirmed=false where singleton;
 if keychallenge_private.blog_search_budget('reserve')->>'reason' is distinct from 'confirmation' then raise exception 'initial confirmation';end if;
 update public.keychallenge_blog_search_status set enabled=true,provider_limits_confirmed=true,monthly_limit=1,blocked_until=null where singleton;
 perform keychallenge_private.blog_search_budget('reserve');
 perform keychallenge_private.blog_search_budget('provider_quota');
 perform keychallenge_private.blog_search_budget('credentials');
 if (select count(*) from public.keyon_search_alerts)<>5 then raise exception 'missing alert'; end if;
 perform keychallenge_private.blog_search_budget('confirm');
 if exists(select from public.keyon_search_alerts where kind='credentials') then raise exception 'credentials'; end if;
end $test$;
select 'ok' as checks; rollback;
