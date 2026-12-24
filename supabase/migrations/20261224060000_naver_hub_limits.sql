-- NAVER API HUB: both search paths share the same application and locked status row.
alter table public.keychallenge_blog_search_status
 alter column daily_limit set default 5000,
 add column search_call_times timestamptz[] not null default '{}';
update public.keychallenge_blog_search_status set daily_limit=least(daily_limit,5000) where singleton;
alter table public.keychallenge_blog_search_status add constraint keyon_hub_daily_max check(daily_limit<=5000);

CREATE OR REPLACE FUNCTION keychallenge_private.blog_search_budget(p_action text DEFAULT 'status'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 s public.keychallenge_blog_search_status;
 recent timestamptz[]; reserved_at timestamptz;
 local_now timestamp; d date; month_start date; next_day timestamptz; next_month timestamptz;
 day_calls bigint; month_calls bigint; reason text; message text; retry_at timestamptz;
begin
 if p_action not in ('status','reserve','confirm','pause','provider_quota','credentials') then raise exception 'Unknown budget action'; end if;
 -- This lock serializes reservations across every worker and every user.
 select * into s from public.keychallenge_blog_search_status where singleton for update;
 if not found then raise exception 'Search limits unavailable'; end if;
 local_now:=clock_timestamp() at time zone 'Asia/Seoul'; d:=local_now::date;
 month_start:=date_trunc('month',local_now)::date;
 next_day:=((d+1)::timestamp at time zone 'Asia/Seoul')+interval '5 minutes';
 next_month:=((date_trunc('month',local_now)+interval '1 month') at time zone 'Asia/Seoul')+interval '5 minutes';
 if p_action='pause' then
  update public.keychallenge_blog_search_status set enabled=false,stop_reason='paused',updated_at=now() where singleton returning * into s;
 elsif p_action='confirm' then
  if not s.configured then raise exception 'Connect API HUB credentials first'; end if;
  update public.keychallenge_blog_search_status set enabled=true,provider_limits_confirmed=true,
   free_confirmed_until=now()+interval '30 days',updated_at=now(),
   stop_reason=case when blocked_until>now() then stop_reason else null end
   where singleton returning * into s;
 elsif p_action='provider_quota' then
  update public.keychallenge_blog_search_status set blocked_until=greatest(coalesce(blocked_until,next_month),next_month),
   stop_reason='provider_quota',updated_at=now() where singleton returning * into s;
 elsif p_action='credentials' then
  update public.keychallenge_blog_search_status set enabled=false,stop_reason='credentials',updated_at=now() where singleton returning * into s;
 end if;
 select coalesce(sum(calls) filter(where usage_day=d),0),coalesce(sum(calls),0)
  into day_calls,month_calls from public.keychallenge_blog_search_usage where usage_day>=month_start and usage_day<=d;
 if not s.configured then reason:='unconfigured';
 elsif not s.enabled then reason:=case when s.stop_reason='credentials' then 'credentials' else 'paused' end;
 elsif not s.provider_limits_confirmed or s.free_confirmed_until is null or s.free_confirmed_until<=clock_timestamp() then reason:='confirmation';
 elsif s.blocked_until>clock_timestamp() then reason:=coalesce(s.stop_reason,'provider_quota'); retry_at:=s.blocked_until;
 elsif month_calls>=s.monthly_limit then reason:='monthly_limit'; retry_at:=next_month;
 elsif day_calls>=s.daily_limit then reason:='daily_limit'; retry_at:=next_day;
 end if;
 if reason in ('daily_limit','monthly_limit') then
  update public.keychallenge_blog_search_status set blocked_until=retry_at,stop_reason=reason,updated_at=now() where singleton;
 end if;
 message:=case reason
  when 'unconfigured' then '운영자의 네이버 API HUB 연결을 기다리고 있습니다.'
  when 'paused' then '운영자가 검색 점검을 일시 중지했습니다.'
  when 'credentials' then '네이버 API HUB 연결 정보를 확인할 때까지 검색 점검을 중지합니다.'
  when 'confirmation' then '운영자가 무료 제공 정책과 네이버 호출 한도를 다시 확인할 때까지 검색 점검을 중지합니다.'
  when 'provider_quota' then '네이버의 호출 제한 응답으로 이번 달 검색 점검을 중지합니다.'
  when 'daily_limit' then '오늘의 공용 검색 한도에 도달했습니다. 다음 날 한도 초기화 후 검색 점검 버튼으로 다시 요청해 주세요.'
  when 'monthly_limit' then '이번 달 공용 검색 한도에 도달했습니다. 다음 달 한도 초기화 후 검색 점검 버튼으로 다시 요청해 주세요.'
  else null end;
 if reason is null and p_action='reserve' then
  reserved_at:=clock_timestamp();
  select coalesce(array_agg(t order by t),'{}') into recent
   from unnest(s.search_call_times) as times(t) where t>reserved_at-interval '1 second';
  if cardinality(recent)>=20 then
   return jsonb_build_object('allowed',false,'reason','second_limit',
     'message','동시에 검색 요청이 많습니다. 잠시 후 다시 시도해 주세요.',
     'retry_at',recent[1]+interval '1 second');
  end if;
  update public.keychallenge_blog_search_status set search_call_times=array_append(recent,reserved_at) where singleton;
  insert into public.keychallenge_blog_search_usage(usage_day,calls) values(d,1)
   on conflict(usage_day) do update set calls=keychallenge_blog_search_usage.calls+1;
  day_calls:=day_calls+1; month_calls:=month_calls+1;
 end if;
 return jsonb_build_object('allowed',reason is null,'reason',reason,'message',message,'retry_at',retry_at,
  'daily_used',day_calls,'monthly_used',month_calls,'daily_limit',s.daily_limit,'monthly_limit',s.monthly_limit,
  'configured',s.configured,'enabled',s.enabled,'free_confirmed_until',s.free_confirmed_until,
  'provider_limits_confirmed',s.provider_limits_confirmed,
  'valid_before',least(next_day-interval '5 minutes',s.free_confirmed_until,clock_timestamp()+interval '10 seconds'));
end $function$;
