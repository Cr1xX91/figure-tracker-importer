begin;

create function figtracker_importer.provision_manager_created_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    visible_name text := btrim(new.raw_user_meta_data ->> 'display_name');
begin
    if new.raw_app_meta_data -> 'figtracker_created_by_manager' is distinct from 'true'::jsonb then
        return new;
    end if;
    if visible_name is null or char_length(visible_name) not between 1 and 80
        or new.email_confirmed_at is null then
        raise invalid_parameter_value using message = 'Invalid FigTracker application profile';
    end if;
    insert into figtracker_importer.app_users(user_id, display_name)
    values (new.id, visible_name);
    return new;
end;
$$;

revoke all on function figtracker_importer.provision_manager_created_user() from public, anon, authenticated;

create trigger figtracker_provision_manager_created_user
after insert on auth.users
for each row execute function figtracker_importer.provision_manager_created_user();

commit;
