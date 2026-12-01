begin;

create or replace function public.figtracker_list_users() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    if not public.figtracker_can_edit() then
        raise insufficient_privilege using message = 'Administrator access required';
    end if;
    return (
        select coalesce(jsonb_agg(jsonb_build_object(
            'id', profile.user_id, 'email', account.email, 'createdAt', profile.created_at,
            'displayName', profile.display_name, 'bannedAt', profile.banned_at,
            'avatarPath', profile.avatar_path, 'lastSignInAt', account.last_sign_in_at,
            'isAdmin', editor.user_id is not null
        ) order by profile.created_at, profile.user_id), '[]'::jsonb)
        from figtracker_importer.app_users profile
        join auth.users account on account.id = profile.user_id
        left join figtracker_importer.editors editor on editor.user_id = profile.user_id
    );
end;
$$;

create policy figtracker_admin_avatar_read on storage.objects for select to authenticated
using (bucket_id = 'figtracker-avatars' and public.figtracker_can_edit());

notify pgrst, 'reload schema';
commit;
