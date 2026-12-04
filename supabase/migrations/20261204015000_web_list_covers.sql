begin;

alter table figtracker_importer.user_lists
    add column cover_figure_id uuid,
    add constraint list_cover_is_member
        foreign key (user_id, id, cover_figure_id)
        references figtracker_importer.user_list_items(user_id, list_id, figure_id)
        on delete set null (cover_figure_id);

create or replace function public.figtracker_my_custom_lists() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare account_id uuid := figtracker_importer.require_app_user();
begin
    return coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', l.id, 'name', l.name,
            'coverFigureId', case when not cover.is_hidden then cover.id end,
            'figureIds', array(
                select i.figure_id from figtracker_importer.user_list_items i
                join figtracker_importer.figures f on f.id = i.figure_id
                where i.user_id = account_id and i.list_id = l.id and not f.is_hidden
                order by i.figure_id
            )
        ) order by l.name, l.id)
        from figtracker_importer.user_lists l
        left join figtracker_importer.figures cover on cover.id = l.cover_figure_id
        where l.user_id = account_id
    ), '[]'::jsonb);
end;
$$;

create function public.figtracker_set_my_list_cover(target_list uuid, target_figure uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare account_id uuid := figtracker_importer.require_app_user();
begin
    perform from figtracker_importer.user_lists
    where id = target_list and user_id = account_id for update;
    if not found then raise no_data_found; end if;

    if target_figure is not null and not exists (
        select from figtracker_importer.user_list_items i
        join figtracker_importer.figures f on f.id = i.figure_id
        where i.user_id = account_id and i.list_id = target_list
            and i.figure_id = target_figure and not f.is_hidden
    ) then
        raise no_data_found;
    end if;

    update figtracker_importer.user_lists set cover_figure_id = target_figure
    where id = target_list and user_id = account_id;
end;
$$;

revoke all on function public.figtracker_set_my_list_cover(uuid,uuid)
    from public, anon, authenticated;
grant execute on function public.figtracker_set_my_list_cover(uuid,uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
