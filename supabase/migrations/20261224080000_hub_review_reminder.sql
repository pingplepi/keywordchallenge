-- Keep the original confirmation and 30-day reminder date. Only elapsed time
-- ceases to be a stop condition. Keep existing function privileges and checks.
do $migration$
declare fn regprocedure; src text; modified text;
begin
 foreach fn in array array[
   'keychallenge_private.blog_credentials(jsonb)'::regprocedure,
   'keychallenge_private.request_blog_search()'::regprocedure,
   'keychallenge_private.blog_search_budget(text)'::regprocedure
 ] loop
   src:=pg_get_functiondef(fn);
   modified:=replace(src,'and free_confirmed_until>now()','and free_confirmed_until is not null');
   modified:=replace(modified,'and free_confirmed_until>clock_timestamp()','and free_confirmed_until is not null');
   modified:=replace(modified,' or s.free_confirmed_until<=clock_timestamp()','');
   modified:=replace(modified,',s.free_confirmed_until,clock_timestamp()+interval ''10 seconds''',',clock_timestamp()+interval ''10 seconds''');
   modified:=replace(modified,'운영자가 무료 제공 정책과 네이버 호출 한도를 다시 확인할 때까지 검색 점검을 중지합니다.','검색 서비스 연결을 준비하고 있습니다.');
   if src=modified or modified like '%free_confirmed_until>%' or modified like '%free_confirmed_until<%'
      or modified like '%,s.free_confirmed_until,clock_timestamp()%' then
     raise exception 'Unexpected policy checks in %',fn;
   end if;
   execute modified;
 end loop;
end $migration$;
comment on column public.keychallenge_blog_search_status.free_confirmed_until is
 'Next administrator review reminder. Passing this date does not disable searches.';
