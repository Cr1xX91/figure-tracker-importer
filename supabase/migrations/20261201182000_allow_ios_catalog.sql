begin;

create function public.figtracker_app_catalog() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    if not exists (
        select 1 from figtracker_importer.app_users
        where user_id = auth.uid() and banned_at is null
    ) then
        raise insufficient_privilege using message = 'Active FigTracker account required';
    end if;
    return jsonb_path_query_array(figtracker_importer.figtracker_catalog(), '$[*] ? (@.isHidden == false)');
end;
$$;

revoke all on function public.figtracker_app_catalog() from public, anon, authenticated;
grant execute on function public.figtracker_app_catalog() to authenticated;

notify pgrst, 'reload schema';
commit;
