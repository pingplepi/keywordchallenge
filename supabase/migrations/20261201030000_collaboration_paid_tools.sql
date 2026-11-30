create function keyon_collab_private.guard_paid_tools() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if keychallenge_membership_private.paid_for(new.user_id) then return new; end if;
 if tg_table_name='keyon_collaborations' then
  new.reminder_enabled := false;
  if tg_op='INSERT' then
   if coalesce(new.source_text,'')='' and coalesce(new.source_name,'')='' then return new; end if;
  elsif new.source_text is not distinct from old.source_text and new.source_name is not distinct from old.source_name then
   return new;
  end if;
 end if;
 raise exception using errcode='42501',message='메일·가이드 가져오기는 블로거·인플루언서 등급에서 이용할 수 있습니다.';
end $$;
revoke all on function keyon_collab_private.guard_paid_tools() from public;
create trigger guard_paid_collaboration_tools before insert or update on public.keyon_collaborations
for each row execute function keyon_collab_private.guard_paid_tools();
create trigger guard_paid_collaboration_message before insert on public.keyon_collaboration_messages
for each row execute function keyon_collab_private.guard_paid_tools();
do $$
declare definition text;
begin
 definition:=pg_get_functiondef('keyon_collab_private.claim_mail()'::regprocedure);
 if position('source.reminder_enabled' in definition)=0 then raise exception 'Unexpected reminder claim definition'; end if;
 execute replace(definition,'source.reminder_enabled','source.reminder_enabled and keychallenge_membership_private.paid_for(source.user_id)');
 definition:=pg_get_functiondef('keyon_collab_private.ai_action(text,jsonb)'::regprocedure);
 if position('if p_action=''reserve'' then' in definition)=0 then raise exception 'Unexpected AI action definition'; end if;
 execute replace(definition,'if p_action=''reserve'' then',
 'if p_action=''reserve'' then
  if not keychallenge_membership_private.paid_for((p_data->>''user_id'')::uuid) then
   return jsonb_build_object(''ok'',false,''message'',''메일·가이드 가져오기는 블로거·인플루언서 등급에서 이용할 수 있습니다.'');
  end if;');
end $$;
