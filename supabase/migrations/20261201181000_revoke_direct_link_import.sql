begin;

revoke execute on function public.figtracker_import_figure(uuid, text, jsonb)
    from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
