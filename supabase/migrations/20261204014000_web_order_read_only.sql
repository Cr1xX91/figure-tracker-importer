begin;

create function figtracker_importer.require_active_order_reader() returns uuid
language plpgsql stable set search_path = '' as $$
declare account_id uuid := auth.uid();
begin
    if not exists (
        select from figtracker_importer.app_users
        where user_id = account_id and banned_at is null
    ) then
        raise insufficient_privilege using message = 'Active FigTracker account required';
    end if;
    return account_id;
end;
$$;

revoke all on function figtracker_importer.require_active_order_reader()
    from public, anon, authenticated;

create or replace function public.figtracker_my_orders() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare owner_id uuid := figtracker_importer.require_active_order_reader();
begin
    return (
        select coalesce(jsonb_agg(jsonb_build_object(
            'id', p.id, 'store', s.name, 'orderNumber', p.order_number, 'reservedOn', p.reserved_on,
            'expectedPaymentOn', p.expected_payment_on, 'expectedDeliveryOn', p.expected_delivery_on,
            'currency', p.currency, 'status', p.status, 'notes', p.notes, 'carrier', p.carrier,
            'trackingNumber', p.tracking_number, 'shipping', p.shipping::text,
            'importCost', p.import_cost::text, 'additionalCost', p.additional_cost::text,
            'items', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', i.id, 'figureId', i.figure_id, 'releaseDate', i.release_date,
                'releaseRegion', i.release_region, 'quantity', i.quantity, 'unitPrice', i.unit_price::text,
                'collected', exists (select from figtracker_importer.order_collection_receipts r where r.order_item_id = i.id and r.user_id = p.user_id)
            ) order by i.id), '[]'::jsonb) from figtracker_importer.order_items i where i.order_id = p.id),
            'payments', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', t.id, 'paidOn', t.paid_on, 'amount', t.amount::text, 'notes', t.notes
            ) order by t.paid_on, t.id), '[]'::jsonb) from figtracker_importer.order_payments t where t.order_id = p.id)
        ) order by p.reserved_on desc, p.id), '[]'::jsonb)
        from figtracker_importer.orders p
        left join figtracker_importer.order_stores s on s.id = p.store_id
        where p.user_id = owner_id
    );
end;
$$;

create or replace function public.figtracker_my_wrapped_orders() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare owner_id uuid := figtracker_importer.require_active_order_reader();
begin
    return (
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
        where p.user_id = owner_id
    );
end;
$$;

create or replace function public.figtracker_my_order_events(reference_day date default current_date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare owner_id uuid := figtracker_importer.require_active_order_reader();
begin
    return (
        with owned as (
            select p.id, p.expected_payment_on, p.status, p.created_at
            from figtracker_importer.orders p where p.user_id = owner_id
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
    );
end;
$$;

notify pgrst, 'reload schema';
commit;
