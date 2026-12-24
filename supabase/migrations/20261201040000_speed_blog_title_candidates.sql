-- Every eligible fragment contains its own two-character prefix in coverage_tokens.
do $migration$
declare
  original text := pg_get_functiondef('public.keychallenge_blog_title_dashboard(text,text,integer,boolean,text)'::regprocedure);
  optimized text;
begin
  optimized := replace(original, $old$select p.post_id,c.*
  from posts p
  join catalog c on length(c.key)>=2
  where exists (
    select 1 from coverage_tokens t
    where t.post_id=p.post_id and starts_with(c.key,t.fragment)
  )$old$, $new$select t.post_id,c.*
  from coverage_tokens t
  join catalog c on left(c.key,2)=t.fragment
  where length(t.fragment)=2$new$);
  if optimized=original then raise exception 'Unexpected title matching definition'; end if;
  execute optimized;
end
$migration$;
alter function public.keychallenge_blog_title_dashboard(text,text,integer,boolean,text) set jit=off;
