-- No addresses or secrets in the queue. Look up the current verified
-- administrator address at delivery, and discard revoked recipients.
create table keyon_collab_private.search_mail (
 id uuid primary key default gen_random_uuid(),
 recipient uuid not null references auth.users(id) on delete cascade,
 kind text not null, occurred_at timestamptz not null, retry_at timestamptz, cap integer,
 due_at timestamptz not null default now(), attempts int not null default 0,
 lease uuid, sent_at timestamptz
);
alter table keyon_collab_private.search_mail enable row level security;
revoke all on keyon_collab_private.search_mail from public,anon,authenticated;
create index pending_search_mail on keyon_collab_private.search_mail(due_at) where sent_at is null and attempts<3;

create function keyon_collab_private.queue_search_mail() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 -- The search budget serializes events. A blocked request may update retry_at
 -- without changing the original event. Credential recovery deletes its alert.
 if tg_op='UPDATE' and (old.occurred_at=new.occurred_at or new.kind='credentials') then return new; end if;
 insert into keyon_collab_private.search_mail(recipient,kind,occurred_at,retry_at,cap)
 select a.user_id,new.kind,new.occurred_at,new.retry_at,new.cap
 from public.keychallenge_admins a join auth.users u on u.id=a.user_id
 where u.email_confirmed_at is not null and u.email is not null
 and not exists (
  select from keyon_collab_private.search_mail q where q.recipient=a.user_id and q.kind=new.kind
   and q.occurred_at >= case new.kind
    when 'second_limit' then new.occurred_at-interval '1 hour'
    when 'daily_limit' then date_trunc('day',new.occurred_at,'Asia/Seoul')
    when 'monthly_limit' then date_trunc('month',new.occurred_at,'Asia/Seoul')
    when 'provider_quota' then date_trunc('month',new.occurred_at,'Asia/Seoul')
    else new.occurred_at end);
 return new;
end $$;
revoke all on function keyon_collab_private.queue_search_mail() from public,anon,authenticated;
create trigger search_mail_event after insert or update on public.keyon_search_alerts
 for each row execute function keyon_collab_private.queue_search_mail();

create function public.keyon_search_mail_worker(p_action text,p_id uuid default null,p_lease uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare job jsonb;
begin
 if p_action='claim' then
  if not exists(select from keyon_collab_private.mail_settings where singleton and enabled) then return null; end if;
  with candidate as (
   select q.id,u.email from keyon_collab_private.search_mail q
    join public.keychallenge_admins a on a.user_id=q.recipient
    join auth.users u on u.id=a.user_id
   where q.due_at<=now() and q.sent_at is null and q.attempts<3
    and q.occurred_at>now()-interval '24 hours'
    and u.email_confirmed_at is not null and u.email is not null
   order by q.attempts,q.due_at,q.id limit 1 for update of q skip locked
  )
  update keyon_collab_private.search_mail q set lease=gen_random_uuid(),attempts=attempts+1,
   due_at=now()+interval '3 minutes'
  from candidate c where q.id=c.id
  returning jsonb_build_object('id',q.id,'email',c.email,'lease',q.lease,'kind',q.kind,
    'occurred_at',q.occurred_at,'retry_at',q.retry_at,'cap',q.cap) into job;
  return job;
 elsif p_action in ('sent','failed') then
  update keyon_collab_private.search_mail set lease=null,
    sent_at=case when p_action='sent' then now() end
  where id=p_id and lease=p_lease and sent_at is null;
  return to_jsonb(found);
 end if;
 raise exception 'Invalid mail action';
end $$;
revoke all on function public.keyon_search_mail_worker(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.keyon_search_mail_worker(text,uuid,uuid) to service_role;

create function keyon_collab_private.dispatch_search_mail() returns void
language plpgsql security definer set search_path='' as $$
begin
 delete from keyon_collab_private.search_mail where occurred_at<now()-interval '35 days';
 if not exists(select from keyon_collab_private.mail_settings where singleton and enabled) then return; end if;
 if not exists(select from keyon_collab_private.search_mail q join public.keychallenge_admins a on a.user_id=q.recipient
    where q.sent_at is null and q.attempts<3 and q.due_at<=now() and q.occurred_at>now()-interval '24 hours') then return; end if;
 perform net.http_post(url:='https://vuatuabiueppcdbdootw.supabase.co/functions/v1/keyon-collaboration-mail',
  headers:=jsonb_build_object('Content-Type','application/json','x-keychallenge-token',(select decrypted_secret from vault.decrypted_secrets where name='keychallenge_daily_sync_token')),
  body:='{"action":"search-alerts"}'::jsonb,timeout_milliseconds:=55000);
end $$;
revoke all on function keyon_collab_private.dispatch_search_mail() from public,anon,authenticated;
select cron.schedule('keyon-admin-search-alerts','* * * * *','select keyon_collab_private.dispatch_search_mail()');
