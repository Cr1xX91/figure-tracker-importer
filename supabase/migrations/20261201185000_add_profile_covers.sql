begin;

alter table figtracker_importer.app_users add column cover_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('figtracker-covers', 'figtracker-covers', false, 2097152, array['image/jpeg']);

create or replace function public.figtracker_my_profile() returns jsonb
language sql stable security definer set search_path = '' as $$
    select jsonb_build_object(
        'id', profile.user_id, 'email', account.email, 'createdAt', profile.created_at,
        'displayName', profile.display_name, 'avatarPath', profile.avatar_path,
        'coverPath', profile.cover_path,
        'isAdmin', public.figtracker_can_edit(), 'bannedAt', profile.banned_at
    )
    from figtracker_importer.app_users profile join auth.users account on account.id = profile.user_id
    where profile.user_id = auth.uid();
$$;

create function public.figtracker_owns_cover(bucket text, object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
    select bucket = 'figtracker-covers' and object_name = auth.uid()::text || '/cover'
        and exists (
            select 1 from figtracker_importer.app_users where user_id = auth.uid() and banned_at is null
        );
$$;

create policy figtracker_cover_read on storage.objects for select to authenticated
using (public.figtracker_owns_cover(bucket_id, name));
create policy figtracker_cover_insert on storage.objects for insert to authenticated
with check (public.figtracker_owns_cover(bucket_id, name));
create policy figtracker_cover_update on storage.objects for update to authenticated
using (public.figtracker_owns_cover(bucket_id, name))
with check (public.figtracker_owns_cover(bucket_id, name));

create function public.figtracker_save_cover() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare object_name text := auth.uid()::text || '/cover';
begin
    if public.figtracker_owns_cover('figtracker-covers', object_name) is not true then
        raise insufficient_privilege;
    end if;
    if not exists (select 1 from storage.objects where bucket_id = 'figtracker-covers' and name = object_name) then
        raise no_data_found;
    end if;
    update figtracker_importer.app_users set cover_path = object_name
    where user_id = auth.uid() and banned_at is null;
    if not found then raise insufficient_privilege; end if;
    return public.figtracker_my_profile();
end;
$$;

revoke all on function public.figtracker_owns_cover(text,text), public.figtracker_save_cover() from public, anon, authenticated;
grant execute on function public.figtracker_owns_cover(text,text), public.figtracker_save_cover() to authenticated;

notify pgrst, 'reload schema';
commit;
