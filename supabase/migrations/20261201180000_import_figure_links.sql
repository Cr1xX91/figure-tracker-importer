begin;

alter table figtracker_importer.figures add column import_source_url text unique;

create function public.figtracker_import_figure(figure_uuid uuid, source_url text, changes jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
    if not public.figtracker_can_edit() then raise insufficient_privilege; end if;
    if source_url is null or source_url !~ '^https://(www\.amiami\.com/eng/detail/\?gcode=(FIGURE|FIG-[A-Z]+)-[0-9]+|myfigurecollection\.net/item/[1-9][0-9]{0,11})$' then
        raise invalid_parameter_value using message = 'Invalid figure source';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('figtracker_importer.catalog', 0));
    insert into figtracker_importer.figures (id, import_source_url, category_id, classification_id, origin_id)
    values (figure_uuid, source_url, (changes->>'category')::bigint, (changes->>'line')::bigint, (changes->>'origin')::bigint);
    perform public.figtracker_save_edit(figure_uuid, changes);
    return figure_uuid;
end;
$$;

revoke all on function public.figtracker_import_figure(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.figtracker_import_figure(uuid, text, jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
