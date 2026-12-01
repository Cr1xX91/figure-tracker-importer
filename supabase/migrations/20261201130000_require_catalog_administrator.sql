begin;

alter function public.figtracker_catalog() set schema figtracker_importer;
revoke all on function figtracker_importer.figtracker_catalog() from public, anon, authenticated;

create function public.figtracker_catalog() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    if not public.figtracker_can_edit() then
        raise insufficient_privilege using message = 'Administrator access required';
    end if;
    return figtracker_importer.figtracker_catalog();
end;
$$;

revoke all on function public.figtracker_catalog() from public, anon, authenticated;
grant execute on function public.figtracker_catalog() to authenticated;

notify pgrst, 'reload schema';
commit;
