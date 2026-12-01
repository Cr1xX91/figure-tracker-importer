begin;

alter table figtracker_importer.app_users
    add column display_name text check (char_length(display_name) between 1 and 80),
    add column avatar_path text check (avatar_path = user_id::text || '/avatar'),
    add column banned_at timestamptz;

insert into figtracker_importer.app_users (user_id)
select user_id from figtracker_importer.editors on conflict do nothing;

create or replace function public.figtracker_can_edit() returns boolean
language sql stable security definer set search_path = '' as $$
    select exists (
        select 1 from figtracker_importer.editors editor
        join figtracker_importer.app_users profile using (user_id)
        where editor.user_id = auth.uid() and profile.banned_at is null
    );
$$;

create or replace function public.figtracker_my_profile() returns jsonb
language sql stable security definer set search_path = '' as $$
    select jsonb_build_object(
        'id', profile.user_id, 'email', account.email, 'createdAt', profile.created_at,
        'displayName', profile.display_name, 'avatarPath', profile.avatar_path,
        'isAdmin', public.figtracker_can_edit(), 'bannedAt', profile.banned_at
    )
    from figtracker_importer.app_users profile join auth.users account on account.id = profile.user_id
    where profile.user_id = auth.uid();
$$;

create function public.figtracker_save_profile(visible_name text, avatar_uploaded boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
    if char_length(btrim(visible_name)) > 80 then
        raise invalid_parameter_value using message = 'Display name is too long';
    end if;
    update figtracker_importer.app_users
    set display_name = nullif(btrim(visible_name), ''),
        avatar_path = case when avatar_uploaded then user_id::text || '/avatar' else avatar_path end
    where user_id = auth.uid() and banned_at is null;
    if not found then raise insufficient_privilege using message = 'Active profile required'; end if;
    return public.figtracker_my_profile();
end;
$$;

create function public.figtracker_list_users() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    if not public.figtracker_can_edit() then
        raise insufficient_privilege using message = 'Administrator access required';
    end if;
    return (
        select coalesce(jsonb_agg(jsonb_build_object(
            'id', profile.user_id, 'email', account.email, 'createdAt', profile.created_at,
            'displayName', profile.display_name, 'bannedAt', profile.banned_at,
            'isAdmin', editor.user_id is not null
        ) order by profile.created_at, profile.user_id), '[]'::jsonb)
        from figtracker_importer.app_users profile
        join auth.users account on account.id = profile.user_id
        left join figtracker_importer.editors editor on editor.user_id = profile.user_id
    );
end;
$$;

create function public.figtracker_set_user_ban(target_user uuid, blocked boolean) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
    blocked_since timestamptz;
begin
    if not public.figtracker_can_edit() or target_user = auth.uid() then
        raise insufficient_privilege using message = 'Administrator access required; self-ban is forbidden';
    end if;
    if blocked is null then raise invalid_parameter_value; end if;
    update figtracker_importer.app_users
    set banned_at = case when blocked then coalesce(banned_at, now()) else null end
    where user_id = target_user
    returning banned_at into blocked_since;
    if not found then raise no_data_found; end if;
    return blocked_since;
end;
$$;

revoke all on function public.figtracker_save_profile(text,boolean), public.figtracker_list_users(),
    public.figtracker_set_user_ban(uuid,boolean) from public, anon, authenticated;
grant execute on function public.figtracker_save_profile(text,boolean), public.figtracker_list_users(),
    public.figtracker_set_user_ban(uuid,boolean) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('figtracker-avatars', 'figtracker-avatars', false, 2097152, array['image/jpeg','image/png','image/webp']);

create function public.figtracker_owns_avatar(bucket text, object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
    select bucket = 'figtracker-avatars' and object_name = auth.uid()::text || '/avatar'
        and exists (
            select 1 from figtracker_importer.app_users where user_id = auth.uid() and banned_at is null
        );
$$;
revoke all on function public.figtracker_owns_avatar(text,text) from public, anon, authenticated;
grant execute on function public.figtracker_owns_avatar(text,text) to authenticated;

create policy figtracker_avatar_read on storage.objects for select to authenticated
using (public.figtracker_owns_avatar(bucket_id, name));
create policy figtracker_avatar_insert on storage.objects for insert to authenticated
with check (public.figtracker_owns_avatar(bucket_id, name));
create policy figtracker_avatar_update on storage.objects for update to authenticated
using (public.figtracker_owns_avatar(bucket_id, name))
with check (public.figtracker_owns_avatar(bucket_id, name));

notify pgrst, 'reload schema';
commit;
