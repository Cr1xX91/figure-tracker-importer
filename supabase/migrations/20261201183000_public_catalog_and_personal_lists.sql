begin;

create or replace function public.figtracker_app_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
    select jsonb_path_query_array(figtracker_importer.figtracker_catalog(), '$[*] ? (@.isHidden == false)')
$$;
grant execute on function public.figtracker_app_catalog() to anon;

create table figtracker_importer.personal_figures (
    user_id uuid not null references figtracker_importer.app_users(user_id) on delete cascade,
    figure_id uuid not null references figtracker_importer.figures(id) on delete cascade,
    list_name text not null check (list_name in ('collection', 'wishlist')),
    primary key (user_id, list_name, figure_id)
);
alter table figtracker_importer.personal_figures enable row level security;
revoke all on figtracker_importer.personal_figures from public, anon, authenticated;
create index personal_figures_figure_idx on figtracker_importer.personal_figures(figure_id);

create function figtracker_importer.require_app_user() returns uuid
language plpgsql security definer set search_path = '' as $$
declare account_id uuid := auth.uid();
begin
    insert into figtracker_importer.app_users(user_id)
    select id from auth.users where id = account_id and email_confirmed_at is not null
    on conflict (user_id) do nothing;
    if not exists (select 1 from figtracker_importer.app_users where user_id = account_id and banned_at is null) then
        raise insufficient_privilege using message = 'Active FigTracker account required';
    end if;
    return account_id;
end;
$$;
revoke all on function figtracker_importer.require_app_user() from public, anon, authenticated;

create function public.figtracker_my_lists() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare account_id uuid := figtracker_importer.require_app_user();
begin
    return coalesce((select jsonb_agg(jsonb_build_object('figureId', p.figure_id, 'list', p.list_name))
        from figtracker_importer.personal_figures p
        join figtracker_importer.figures f on f.id = p.figure_id
        where p.user_id = account_id and not f.is_hidden), '[]'::jsonb);
end;
$$;

create function public.figtracker_set_my_figure(target_figure uuid, target_list text, included boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare account_id uuid := figtracker_importer.require_app_user();
begin
    if target_list is null or target_list not in ('collection', 'wishlist') or included is null then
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

revoke all on function public.figtracker_my_lists(), public.figtracker_set_my_figure(uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.figtracker_my_lists(), public.figtracker_set_my_figure(uuid,text,boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
