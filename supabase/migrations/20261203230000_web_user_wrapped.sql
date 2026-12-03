begin;

create table public.user_wrapped (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    year integer not null check (year between 2000 and 9999),
    period_start date not null,
    period_end date not null,
    status text not null default 'finalized' check (status = 'finalized'),
    snapshot jsonb not null,
    schema_version integer not null check (schema_version = 1),
    generated_at timestamptz not null default statement_timestamp(),
    finalized_at timestamptz not null default statement_timestamp(),
    unique (user_id, year),
    check (period_start = make_date(year, 1, 1) and period_end = make_date(year, 12, 31)),
    check (
        jsonb_typeof(snapshot) = 'object'
        and snapshot ?& array['version','year','stories','generatedAt']
        and snapshot->'version' = to_jsonb(schema_version)
        and snapshot->'year' = to_jsonb(year)
        and case when jsonb_typeof(snapshot->'stories') = 'array'
            then jsonb_array_length(snapshot->'stories') between 2 and 12 else false end
        and octet_length(snapshot::text) <= 65536
    )
);

alter table public.user_wrapped enable row level security;
revoke all on public.user_wrapped from public, anon, authenticated;
grant select on public.user_wrapped to authenticated;
grant insert (user_id, year, period_start, period_end, schema_version, snapshot) on public.user_wrapped to authenticated;
create policy wrapped_read_owner on public.user_wrapped for select to authenticated
    using (user_id = (select auth.uid()));
create policy wrapped_finalize_owner on public.user_wrapped for insert to authenticated
    with check (user_id = (select auth.uid()) and period_end < (now() at time zone 'UTC')::date);

notify pgrst, 'reload schema';
commit;
