-- Transaction-only simulation. No HTTP calls or delivery.
begin;
do $test$
declare j jsonb; k jsonb; n int;
begin
 if has_function_privilege('authenticated','public.keyon_search_mail_worker(text,uuid,uuid)','execute') then raise exception 'worker exposed'; end if;
 if exists(select from keyon_collab_private.search_mail) then raise exception 'requires empty test queue'; end if;
 insert into public.keyon_search_alerts(kind,cap) values('second_limit',20);
 update public.keyon_search_alerts set occurred_at=clock_timestamp() where kind='second_limit';
 select count(*) into n from keyon_collab_private.search_mail;
 if n<>2 then raise exception 'unexpected recipient count %',n; end if;
 j:=public.keyon_search_mail_worker('claim');
 k:=public.keyon_search_mail_worker('claim');
 if j is null or k is null or j->>'email'=k->>'email' or public.keyon_search_mail_worker('claim') is not null then raise exception 'claim'; end if;
 if public.keyon_search_mail_worker('sent',(j->>'id')::uuid,gen_random_uuid())<>'false'::jsonb then raise exception 'stale lease'; end if;
 perform public.keyon_search_mail_worker('sent',(j->>'id')::uuid,(j->>'lease')::uuid);
 perform public.keyon_search_mail_worker('failed',(k->>'id')::uuid,(k->>'lease')::uuid);
 update keyon_collab_private.search_mail set due_at=now();
 if public.keyon_search_mail_worker('claim')->>'id' is distinct from k->>'id' then raise exception 'retry'; end if;
 insert into public.keyon_search_alerts(kind,cap) values('daily_limit',5000),('monthly_limit',155000),('credentials',null),('provider_quota',null);
 update public.keyon_search_alerts set occurred_at=clock_timestamp();
 if (select count(*) from keyon_collab_private.search_mail)<>10 then raise exception 'duplicate'; end if;
 delete from public.keyon_search_alerts where kind='credentials';
 insert into public.keyon_search_alerts(kind) values('credentials');
 if (select count(*) from keyon_collab_private.search_mail)<>12 then raise exception 'recovery'; end if;
end $test$;
select 'ok' as checks;rollback;
