alter table keychallenge_membership_private.plans drop constraint plans_code_check;
alter table keychallenge_membership_private.plans add check (code in ('basic','blogger','influencer','plus'));
insert into keychallenge_membership_private.plans(code,daily_search,saved_keywords,publishing_plans,influencer_profiles)
select t.code,p.daily_search,p.saved_keywords,p.publishing_plans,p.influencer_profiles
from keychallenge_membership_private.plans p cross join (values ('blogger'),('influencer')) t(code) where p.code='plus';
update keychallenge_membership_private.accounts set tier='basic', starts_on=null,expires_on=null,revision=revision+1 where tier='plus';
delete from keychallenge_membership_private.plans where code='plus';
alter table keychallenge_membership_private.plans drop constraint plans_code_check;
alter table keychallenge_membership_private.plans add check (code in ('basic','blogger','influencer'));
alter table keychallenge_membership_private.accounts add check(tier='basic' or starts_on is not null);

create or replace function keychallenge_membership_private.effective_tier(p_tier text,p_start date,p_end date) returns text
language sql stable security invoker set search_path='' as $$
  select case when p_tier<>'basic' and p_start<=(now() at time zone 'Asia/Seoul')::date
    and (p_end is null or p_end>=(now() at time zone 'Asia/Seoul')::date) then p_tier else 'basic' end;
$$;

create or replace function keychallenge_membership_private.limits_for(p_user uuid) returns keychallenge_membership_private.plans
language sql stable security invoker set search_path='' as $$
  select p.code,case when ad.user_id is null then p.daily_search end,case when ad.user_id is null then p.saved_keywords end,case when ad.user_id is null then p.publishing_plans end,case when ad.user_id is null then p.influencer_profiles end,p.revision,p.updated_at from keychallenge_membership_private.plans p left join public.keychallenge_admins ad on ad.user_id=p_user where p.code=coalesce((select
    keychallenge_membership_private.effective_tier(a.tier,a.starts_on,a.expires_on)
    from keychallenge_membership_private.accounts a where a.user_id=p_user),'basic');
$$;

create or replace function keychallenge_membership_private.member_status(p_user uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('tier',l.code,'assigned_tier',coalesce(a.tier,'basic'),
    'starts_on',a.starts_on,'expires_on',a.expires_on,'revision',coalesce(a.revision,0),
    'state',case when a.tier<>'basic' and a.starts_on>(now() at time zone 'Asia/Seoul')::date then 'scheduled'
      when a.tier<>'basic' and a.expires_on<(now() at time zone 'Asia/Seoul')::date then 'expired'
      when l.code<>'basic' then 'active' else 'basic' end,
    'limits',jsonb_build_object('daily_search',l.daily_search,'saved_keywords',l.saved_keywords,
      'publishing_plans',l.publishing_plans,'influencer_profiles',l.influencer_profiles),
    'usage',jsonb_build_object('daily_search',coalesce((select u.day_count from public.keychallenge_keyword_lookup_usage u
      where u.user_id=p_user and u.usage_day=(now() at time zone 'Asia/Seoul')::date),0),
      'saved_keywords',(select count(*) from public.keychallenge_blog_keywords k where k.user_id=p_user and not k.archived),
      'publishing_plans',(select count(*) from public.keychallenge_blog_plans b where b.user_id=p_user and not b.archived),
      'influencer_profiles',(select count(*) from public.keychallenge_profiles p where p.user_id=p_user)))
  from keychallenge_membership_private.limits_for(p_user) l
  left join keychallenge_membership_private.accounts a on a.user_id=p_user;
$$;

create or replace function keychallenge_membership_private.api(p_action text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); target uuid; requested_tier text; effective text; start_day date; end_day date;
  note text; why text; expected_revision integer; before_row jsonb; after_row jsonb; output jsonb;
  account keychallenge_membership_private.accounts; limits keychallenge_membership_private.plans;
  query_text text; tier_filter text; page_number integer; limit_names text[]:=array['daily_search','saved_keywords','publishing_plans','influencer_profiles']; item text;
begin
  if actor is null or not exists(select 1 from auth.users where id=actor and deleted_at is null) then
    raise exception using errcode='42501',message='로그인 후 이용해 주세요.';
  end if;
  if jsonb_typeof(p_input)<>'object' or p_input is null or length(p_input::text)>12000 then raise exception '요청 내용을 확인해 주세요.'; end if;
  if p_action in ('self','can_connect') then
    insert into keychallenge_membership_private.accounts(user_id) values(actor) on conflict do nothing;
    if p_action='self' then return keychallenge_membership_private.member_status(actor); end if;
    select * into limits from keychallenge_membership_private.limits_for(actor);
    return jsonb_build_object('allowed',limits.influencer_profiles is null or
      exists(select 1 from public.keychallenge_profiles where user_id=actor and influencer_id=p_input->>'influencer_id') or
      (select count(*) from public.keychallenge_profiles where user_id=actor)<limits.influencer_profiles);
  end if;
  if not exists(select 1 from public.keychallenge_admins where user_id=actor) then
    raise exception using errcode='42501',message='관리자만 회원 정보를 관리할 수 있습니다.';
  end if;
  if p_action='list' then
    query_text:=left(coalesce(p_input->>'query',''),100);tier_filter:=coalesce(p_input->>'tier','');
    page_number:=least(greatest(coalesce((p_input->>'page')::integer,1),1),10000);
    with matches as materialized(select * from keychallenge_membership_private.member_directory d
      where (query_text='' or strpos(lower(coalesce(d.email,'')||' '||coalesce(d.blog_id,'')),lower(query_text))>0)
        and (tier_filter='' or d.tier=tier_filter or (tier_filter='expired' and d.membership_state='expired'))),
    page_rows as(select * from matches order by joined_at desc,user_id limit 25 offset (page_number-1)*25)
    select jsonb_build_object('total',(select count(*) from matches),'items',coalesce((select jsonb_agg(to_jsonb(page_rows)) from page_rows),'[]'),
      'summary',(select jsonb_build_object('total',count(*),'basic',count(*) filter(where tier='basic'),
        'plus',count(*) filter(where tier<>'basic'),'unconfirmed',count(*) filter(where email_confirmed_at is null)) from keychallenge_membership_private.member_directory),
      'plans',(select jsonb_agg(to_jsonb(p) order by p.code) from keychallenge_membership_private.plans p),
      'changes',coalesce((select jsonb_agg(to_jsonb(x)) from (select a.id,a.tier,a.before_value,a.after_value,a.reason,a.created_at,u.email actor
        from keychallenge_membership_private.audit a left join auth.users u on u.id=a.actor_id where a.action='limits' order by a.created_at desc,a.id desc limit 10) x),'[]')) into output;
    return output;
  end if;
  if p_action in ('detail','save_member') then
    target:=(p_input->>'user_id')::uuid;
    if target is null or not exists(select 1 from auth.users where id=target and deleted_at is null) then raise exception '회원을 찾지 못했습니다.'; end if;
    insert into keychallenge_membership_private.accounts(user_id) values(target) on conflict do nothing;
    if p_action='detail' then
      select to_jsonb(d) into output from keychallenge_membership_private.member_directory d where d.user_id=target;
      return jsonb_build_object('member',output,'membership',keychallenge_membership_private.member_status(target),
        'admin_note',(select admin_note from keychallenge_membership_private.accounts where user_id=target),
        'profiles',coalesce((select jsonb_agg(influencer_id order by influencer_id) from public.keychallenge_profiles where user_id=target),'[]'),
        'history',coalesce((select jsonb_agg(to_jsonb(x)) from (select a.id,a.tier,a.before_value,a.after_value,a.reason,a.created_at,u.email actor
          from keychallenge_membership_private.audit a left join auth.users u on u.id=a.actor_id where a.user_id=target order by a.created_at desc,a.id desc limit 30) x),'[]'));
    end if;
    requested_tier:=p_input->>'tier'; start_day:=nullif(p_input->>'starts_on','')::date;end_day:=nullif(p_input->>'expires_on','')::date;
    note:=coalesce(p_input->>'admin_note','');why:=trim(coalesce(p_input->>'reason',''));expected_revision:=(p_input->>'revision')::integer;
    if requested_tier is null or requested_tier not in ('basic','blogger','influencer') or length(note)>2000 or length(why) not between 1 and 300 or expected_revision is null then raise exception '등급과 변경 사유를 확인해 주세요.'; end if;
    if requested_tier='basic' then start_day:=null;end_day:=null;
    elsif start_day is null or (end_day is not null and end_day<start_day) then raise exception '등급 시작일과 만료일을 확인해 주세요.'; end if;
    select * into account from keychallenge_membership_private.accounts where user_id=target for update;
    if account.revision<>expected_revision then raise exception '다른 관리자가 변경한 내용이 있습니다. 회원 정보를 다시 열어 주세요.'; end if;
    before_row:=to_jsonb(account)-'created_at'-'updated_at';
    update keychallenge_membership_private.accounts set tier=requested_tier,starts_on=start_day,expires_on=end_day,admin_note=note,revision=revision+1,updated_at=now()
      where user_id=target returning to_jsonb(accounts)-'created_at'-'updated_at' into after_row;
    insert into keychallenge_membership_private.audit(actor_id,user_id,action,tier,before_value,after_value,reason)
      values(actor,target,'member',requested_tier,before_row,after_row,why);
    return jsonb_build_object('ok',true);
  end if;
  if p_action='save_limits' then
    requested_tier:=p_input->>'tier';why:=trim(coalesce(p_input->>'reason',''));expected_revision:=(p_input->>'revision')::integer;
    if requested_tier is null or requested_tier not in ('basic','blogger','influencer') or length(why) not between 1 and 300 or expected_revision is null then raise exception '등급과 변경 사유를 확인해 주세요.'; end if;
    foreach item in array limit_names loop
      if not (p_input ? item) or (p_input->item<>'null'::jsonb and (jsonb_typeof(p_input->item)<>'number' or (p_input->>item)!~'^[0-9]{1,7}$' or (p_input->>item)::integer>1000000)) then
        raise exception '한도는 0~1,000,000 사이 정수 또는 제한 없음으로 입력해 주세요.';
      end if;
    end loop;
    select * into limits from keychallenge_membership_private.plans where code=requested_tier for update;
    if limits.revision<>expected_revision then raise exception '다른 관리자가 한도를 변경했습니다. 목록을 새로 불러와 주세요.'; end if;
    before_row:=to_jsonb(limits)-'updated_at';
    update keychallenge_membership_private.plans set daily_search=(p_input->>'daily_search')::integer,saved_keywords=(p_input->>'saved_keywords')::integer,
      publishing_plans=(p_input->>'publishing_plans')::integer,influencer_profiles=(p_input->>'influencer_profiles')::integer,
      revision=revision+1,updated_at=now() where code=requested_tier returning to_jsonb(plans)-'updated_at' into after_row;
    insert into keychallenge_membership_private.audit(actor_id,action,tier,before_value,after_value,reason) values(actor,'limits',requested_tier,before_row,after_row,why);
    return jsonb_build_object('ok',true);
  end if;
  raise exception '지원하지 않는 회원 관리 요청입니다.';
end $$;

do $migration$
declare body text;
begin
  body := pg_get_viewdef('keychallenge_membership_private.member_directory'::regclass,true);
  body := replace(body, 'a.tier = ''plus''', 'a.tier <> ''basic''');
  execute 'create or replace view keychallenge_membership_private.member_directory with(security_invoker=true) as ' || body;
end
$migration$;
