begin;

create function public.figtracker_my_wrapped_orders() returns jsonb
language sql stable security definer set search_path = '' as $$
    select coalesce(jsonb_agg(jsonb_build_object(
        'reservedOn', p.reserved_on,
        'status', p.status,
        'receivedOn', h.received_on,
        'items', (select coalesce(jsonb_agg(jsonb_build_object(
            'figureId', i.figure_id, 'quantity', i.quantity, 'releaseDate', i.release_date
        ) order by i.id), '[]'::jsonb) from figtracker_importer.order_items i where i.order_id = p.id)
    ) order by p.reserved_on, p.id), '[]'::jsonb)
    from figtracker_importer.orders p
    left join lateral (
        select min(changed_at)::date as received_on from figtracker_importer.order_status_history
        where order_id = p.id and status = 'RECEIVED'
    ) h on true
    where p.user_id = figtracker_importer.require_app_user()
$$;

create table figtracker_importer.catalog_release_changes (
    id bigint generated always as identity primary key,
    figure_id uuid not null references figtracker_importer.figures(id) on delete cascade,
    previous_dates text[] not null,
    current_dates text[] not null,
    changed_at timestamptz not null default now()
);
create index catalog_release_changes_figure_date_idx
    on figtracker_importer.catalog_release_changes(figure_id, changed_at);
alter table figtracker_importer.catalog_release_changes enable row level security;

create function figtracker_importer.catalog_release_dates(source text) returns text[]
language sql immutable set search_path = '' as $$
    with matched as (
        select regexp_match(line, '^([0-9]{4}-[0-9]{2}(?:-[0-9]{2})?)(?:[[:space:]•·(]|$)') as iso,
            regexp_match(line, '^([0-9]{1,2})(?:/([0-9]{1,2}))?/([0-9]{4})(?:[[:space:]•·(]|$)') as legacy
        from regexp_split_to_table(coalesce(source, ''), E'\n') line
    ), dates as (
        select coalesce(iso[1], legacy[3] || '-' || lpad(legacy[1], 2, '0') ||
            coalesce('-' || lpad(legacy[2], 2, '0'), '')) as date
        from matched
    )
    select coalesce(array_agg(distinct date order by date) filter (where date is not null), array[]::text[]) from dates
$$;

create function figtracker_importer.capture_catalog_release_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    old_dates text[] := figtracker_importer.catalog_release_dates(old.releases);
    new_dates text[] := figtracker_importer.catalog_release_dates(new.releases);
begin
    if old_dates is distinct from new_dates then
        insert into figtracker_importer.catalog_release_changes(figure_id, previous_dates, current_dates)
        values(new.id, old_dates, new_dates);
    end if;
    return new;
end
$$;

create trigger capture_catalog_release_change
    after update of releases on figtracker_importer.figures for each row
    when (old.releases is distinct from new.releases)
    execute function figtracker_importer.capture_catalog_release_change();

revoke all on function figtracker_importer.catalog_release_dates(text),
    figtracker_importer.capture_catalog_release_change() from public, anon, authenticated;

create function public.figtracker_my_order_events(reference_day date default current_date) returns jsonb
language sql stable security definer set search_path = '' as $$
    with owned as (
        select p.id, p.expected_payment_on, p.status, p.created_at
        from figtracker_importer.orders p where p.user_id = figtracker_importer.require_app_user()
    ), events as (
        select 'payment:' || id || ':' || expected_payment_on as id, 'payment_due' as kind,
            expected_payment_on::text as event_date, id as order_id
        from owned
        where status in ('PREORDERED', 'PENDING_PAYMENT')
            and expected_payment_on between reference_day and reference_day + 14
        union all
        select 'release:' || i.id || ':' || i.release_date, 'release_due', i.release_date, p.id
        from owned p join figtracker_importer.order_items i on i.order_id = p.id
        where p.status not in ('CANCELLED', 'RECEIVED') and (
            i.release_date between reference_day::text and (reference_day + 14)::text
            or i.release_date = left(reference_day::text, 7)
        )
        union all
        select distinct 'release-change:' || c.id || ':' || p.id, 'release_changed', c.changed_at::date::text, p.id
        from owned p
        join figtracker_importer.order_items i on i.order_id = p.id
        join figtracker_importer.catalog_release_changes c on c.figure_id = i.figure_id
        where p.status not in ('CANCELLED', 'RECEIVED') and c.changed_at >= p.created_at
            and c.changed_at::date between reference_day - 30 and reference_day
            and i.release_date = any(c.previous_dates) and not (i.release_date = any(c.current_dates))
        union all
        select 'status:' || h.id, lower(h.status::text), h.changed_at::date::text, p.id
        from owned p join figtracker_importer.order_status_history h on h.order_id = p.id
        where h.status in ('SHIPPED', 'RECEIVED') and h.changed_at::date between reference_day - 30 and reference_day
    )
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'kind', kind, 'date', event_date, 'orderId', order_id
    ) order by event_date, id), '[]'::jsonb) from events
$$;

revoke all on function public.figtracker_my_wrapped_orders(), public.figtracker_my_order_events(date) from public, anon, authenticated;
grant execute on function public.figtracker_my_wrapped_orders(), public.figtracker_my_order_events(date) to authenticated;
notify pgrst, 'reload schema';
commit;
