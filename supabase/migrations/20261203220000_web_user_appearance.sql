begin;

create table public.user_preferences (
    user_id uuid primary key references auth.users(id) on delete cascade,
    theme text not null default 'system'
        check (theme in ('system', 'light', 'dark', 'amoled')),
    accent_color text not null default 'amethyst'
        check (accent_color in ('lavender', 'violet', 'amethyst', 'orchid', 'indigo', 'blue', 'emerald', 'gold', 'rose', 'teal')),
    dark_surface text not null default 'neutral'
        check (dark_surface in ('neutral', 'violet', 'slate', 'amoled')),
    created_at timestamptz not null default statement_timestamp(),
    updated_at timestamptz not null default statement_timestamp()
);

alter table public.user_preferences enable row level security;
revoke all on public.user_preferences from public, anon, authenticated;
grant select on public.user_preferences to authenticated;
grant insert (user_id, theme, accent_color, dark_surface) on public.user_preferences to authenticated;
grant update (user_id, theme, accent_color, dark_surface) on public.user_preferences to authenticated;

create policy user_preferences_read_owner on public.user_preferences
    for select to authenticated using (user_id = (select auth.uid()));
create policy user_preferences_insert_owner on public.user_preferences
    for insert to authenticated with check (user_id = (select auth.uid()));
create policy user_preferences_update_owner on public.user_preferences
    for update to authenticated using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

create function public.touch_user_preferences() returns trigger
language plpgsql set search_path = '' as $$
begin
    new.updated_at := statement_timestamp();
    return new;
end;
$$;
revoke all on function public.touch_user_preferences() from public, anon, authenticated;
create trigger user_preferences_updated_at before update on public.user_preferences
    for each row execute function public.touch_user_preferences();

notify pgrst, 'reload schema';
commit;
