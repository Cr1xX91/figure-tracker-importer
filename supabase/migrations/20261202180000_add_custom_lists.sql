begin;

create table figtracker_importer.user_lists (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references figtracker_importer.app_users(user_id) on delete cascade,
    name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
    unique (user_id, id)
);
create table figtracker_importer.user_list_items (
    user_id uuid not null,
    list_id uuid not null,
    figure_id uuid not null references figtracker_importer.figures(id) on delete cascade,
    primary key (user_id, list_id, figure_id),
    foreign key (user_id, list_id) references figtracker_importer.user_lists(user_id, id) on delete cascade
);
create index user_list_items_figure_idx on figtracker_importer.user_list_items(figure_id);
alter table figtracker_importer.user_lists enable row level security;
alter table figtracker_importer.user_list_items enable row level security;
create policy user_lists_owner on figtracker_importer.user_lists
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy user_list_items_owner on figtracker_importer.user_list_items
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on figtracker_importer.user_lists, figtracker_importer.user_list_items from public, anon, authenticated;

create function public.figtracker_my_custom_lists() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare account_id uuid := figtracker_importer.require_app_user();
begin
    return coalesce((
        select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'figureIds',
            array(select i.figure_id from figtracker_importer.user_list_items i
                  join figtracker_importer.figures f on f.id = i.figure_id
                  where i.user_id = account_id and i.list_id = l.id and not f.is_hidden
                  order by i.figure_id)
        ) order by l.name, l.id)
        from figtracker_importer.user_lists l where l.user_id = account_id
    ), '[]'::jsonb);
end;
$$;

create function public.figtracker_change_my_custom_list(
    operation text, target_list uuid default null, list_name text default null,
    target_figure uuid default null, included boolean default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
    account_id uuid := figtracker_importer.require_app_user();
    changed_list uuid;
begin
    case operation
    when 'create' then
        insert into figtracker_importer.user_lists(user_id, name)
        values (account_id, btrim(list_name)) returning id into changed_list;
    when 'rename' then
        update figtracker_importer.user_lists set name = btrim(list_name)
        where id = target_list and user_id = account_id returning id into changed_list;
    when 'delete' then
        delete from figtracker_importer.user_lists
        where id = target_list and user_id = account_id returning id into changed_list;
    when 'membership' then
        select id into changed_list from figtracker_importer.user_lists
        where id = target_list and user_id = account_id for update;
        if changed_list is null then raise no_data_found; end if;
        if included is null or target_figure is null then raise invalid_parameter_value; end if;
        if included then
            if not exists (select 1 from figtracker_importer.figures where id = target_figure and not is_hidden) then
                raise no_data_found;
            end if;
            insert into figtracker_importer.user_list_items(user_id, list_id, figure_id)
            values (account_id, changed_list, target_figure) on conflict do nothing;
        else
            delete from figtracker_importer.user_list_items
            where user_id = account_id and list_id = changed_list and figure_id = target_figure;
        end if;
    else raise invalid_parameter_value;
    end case;
    if changed_list is null then raise no_data_found; end if;
    return changed_list;
end;
$$;

revoke all on function public.figtracker_my_custom_lists(),
    public.figtracker_change_my_custom_list(text,uuid,text,uuid,boolean) from public, anon, authenticated;
grant execute on function public.figtracker_my_custom_lists(),
    public.figtracker_change_my_custom_list(text,uuid,text,uuid,boolean) to authenticated;
notify pgrst, 'reload schema';
commit;
