begin;

alter table figtracker_importer.personal_figures add column added_at timestamptz;
alter table figtracker_importer.personal_figures alter column added_at set default now();

create or replace function public.figtracker_my_lists() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare account_id uuid := figtracker_importer.require_app_user();
begin
    return coalesce((
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'figureId', p.figure_id, 'list', p.list_name, 'addedAt', p.added_at
        )))
        from figtracker_importer.personal_figures p
        join figtracker_importer.figures f on f.id = p.figure_id
        where p.user_id = account_id and not f.is_hidden
    ), '[]'::jsonb);
end;
$$;

notify pgrst, 'reload schema';
commit;
