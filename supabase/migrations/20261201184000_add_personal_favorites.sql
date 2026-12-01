begin;

alter table figtracker_importer.personal_figures
    drop constraint personal_figures_list_name_check,
    add constraint personal_figures_list_name_check
        check (list_name in ('collection', 'wishlist', 'favorites'));

create or replace function public.figtracker_set_my_figure(target_figure uuid, target_list text, included boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare account_id uuid := figtracker_importer.require_app_user();
begin
    if target_list is null or target_list not in ('collection', 'wishlist', 'favorites') or included is null then
        raise invalid_parameter_value;
    end if;
    if included then
        insert into figtracker_importer.personal_figures (user_id, figure_id, list_name)
        select account_id, id, target_list from figtracker_importer.figures where id = target_figure and not is_hidden
        on conflict do nothing;
        if not found and not exists (select 1 from figtracker_importer.figures where id = target_figure and not is_hidden) then
            raise no_data_found;
        end if;
    else
        delete from figtracker_importer.personal_figures
        where user_id = account_id and figure_id = target_figure and list_name = target_list;
    end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
