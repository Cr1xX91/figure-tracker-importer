begin;

create or replace function figtracker_importer.provision_manager_created_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    visible_name text := btrim(new.raw_user_meta_data ->> 'display_name');
begin
    if new.raw_app_meta_data -> 'figtracker_created_by_manager' is distinct from 'true'::jsonb
        or new.email_confirmed_at is null then
        return new;
    end if;
    if visible_name is null or char_length(visible_name) not between 1 and 80 then
        raise invalid_parameter_value using message = 'Invalid FigTracker application profile';
    end if;
    insert into figtracker_importer.app_users(user_id, display_name)
    values (new.id, visible_name)
    on conflict (user_id) do nothing;
    return new;
end;
$$;

revoke all on function figtracker_importer.provision_manager_created_user() from public, anon, authenticated;

create or replace trigger figtracker_provision_manager_created_user
after insert or update of raw_app_meta_data, email_confirmed_at on auth.users
for each row execute function figtracker_importer.provision_manager_created_user();

commit;
