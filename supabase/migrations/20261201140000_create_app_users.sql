begin;

create table figtracker_importer.app_users (
    user_id uuid primary key references auth.users(id) on delete cascade,
    created_at timestamptz not null default now()
);

alter table figtracker_importer.app_users enable row level security;
revoke all on figtracker_importer.app_users from public, anon, authenticated;

create function public.figtracker_my_profile() returns jsonb
language sql stable security definer set search_path = '' as $$
    select jsonb_build_object(
        'id', app_user.user_id,
        'email', auth_user.email,
        'createdAt', app_user.created_at,
        'isAdmin', public.figtracker_can_edit()
    )
    from figtracker_importer.app_users as app_user
    join auth.users as auth_user on auth_user.id = app_user.user_id
    where app_user.user_id = auth.uid();
$$;

revoke all on function public.figtracker_my_profile() from public, anon, authenticated;
grant execute on function public.figtracker_my_profile() to authenticated;

notify pgrst, 'reload schema';
commit;
