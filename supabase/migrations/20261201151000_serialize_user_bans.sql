begin;

create or replace function public.figtracker_set_user_ban(target_user uuid, blocked boolean) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
    blocked_since timestamptz;
begin
    perform pg_advisory_xact_lock(hashtextextended('figtracker_importer.user_bans', 0));
    if not public.figtracker_can_edit() or target_user = auth.uid() then
        raise insufficient_privilege using message = 'Administrator access required; self-ban is forbidden';
    end if;
    if blocked is null then raise invalid_parameter_value; end if;
    update figtracker_importer.app_users
    set banned_at = case when blocked then coalesce(banned_at, now()) else null end
    where user_id = target_user
    returning banned_at into blocked_since;
    if not found then raise no_data_found; end if;
    return blocked_since;
end;
$$;

commit;
