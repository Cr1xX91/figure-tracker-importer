begin;

create type figtracker_importer.order_status as enum (
    'PREORDERED', 'PENDING_PAYMENT', 'PAID', 'PREPARING_SHIPMENT',
    'SHIPPED', 'RECEIVED', 'CANCELLED'
);

create table figtracker_importer.order_stores (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    name text not null check (char_length(btrim(name)) between 1 and 160),
    unique(user_id, name),
    unique(id, user_id)
);

create table figtracker_importer.orders (
    id uuid primary key,
    user_id uuid not null references auth.users(id) on delete cascade,
    store_id uuid,
    foreign key (store_id, user_id) references figtracker_importer.order_stores(id, user_id),
    order_number text check (char_length(order_number) <= 120),
    reserved_on date not null,
    expected_payment_on date,
    expected_delivery_on date,
    currency text check (currency ~ '^[A-Z]{3}$'),
    shipping numeric(14,2) check (shipping >= 0 and shipping <> 'NaN'),
    import_cost numeric(14,2) check (import_cost >= 0 and import_cost <> 'NaN'),
    additional_cost numeric(14,2) check (additional_cost >= 0 and additional_cost <> 'NaN'),
    status figtracker_importer.order_status not null default 'PREORDERED',
    notes text check (char_length(notes) <= 4000),
    carrier text check (char_length(carrier) <= 120),
    tracking_number text check (char_length(tracking_number) <= 120),
    created_at timestamptz not null default now(),
    check (currency is not null or coalesce(shipping, import_cost, additional_cost) is null)
);

create table figtracker_importer.order_items (
    id uuid primary key default gen_random_uuid(),
    order_id uuid not null references figtracker_importer.orders(id) on delete cascade,
    figure_id uuid not null references figtracker_importer.figures(id),
    release_date text check (release_date ~ '^[0-9]{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?$'),
    release_region text check (char_length(release_region) <= 160),
    quantity integer not null check (quantity between 1 and 999),
    unit_price numeric(14,2) check (unit_price >= 0 and unit_price <> 'NaN')
);

create table figtracker_importer.order_payments (
    id uuid primary key,
    order_id uuid not null references figtracker_importer.orders(id) on delete cascade,
    paid_on date not null,
    amount numeric(14,2) not null check (amount > 0 and amount <> 'NaN'),
    notes text check (char_length(notes) <= 2000)
);

create table figtracker_importer.order_status_history (
    id bigint generated always as identity primary key,
    order_id uuid not null references figtracker_importer.orders(id) on delete cascade,
    status figtracker_importer.order_status not null,
    changed_at timestamptz not null default now()
);

create table figtracker_importer.order_collection_receipts (
    order_item_id uuid primary key references figtracker_importer.order_items(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    added_at timestamptz not null default now()
);
alter table figtracker_importer.order_collection_receipts enable row level security;
create policy order_receipt_owner on figtracker_importer.order_collection_receipts for select to authenticated
    using (user_id = auth.uid());

create index orders_owner_date_idx on figtracker_importer.orders(user_id, reserved_on desc);
create index order_items_order_idx on figtracker_importer.order_items(order_id);
create index order_items_figure_idx on figtracker_importer.order_items(figure_id);
create index order_payments_order_idx on figtracker_importer.order_payments(order_id);
create index order_status_history_order_idx on figtracker_importer.order_status_history(order_id);

alter table figtracker_importer.order_stores enable row level security;
alter table figtracker_importer.orders enable row level security;
alter table figtracker_importer.order_items enable row level security;
alter table figtracker_importer.order_payments enable row level security;
alter table figtracker_importer.order_status_history enable row level security;

create policy order_stores_owner on figtracker_importer.order_stores for select to authenticated using (user_id = auth.uid());
create policy orders_owner on figtracker_importer.orders for select to authenticated using (user_id = auth.uid());
create policy order_items_owner on figtracker_importer.order_items for select to authenticated using (
    exists (select from figtracker_importer.orders p where p.id = order_id and p.user_id = auth.uid())
);
create policy order_payments_owner on figtracker_importer.order_payments for select to authenticated using (
    exists (select from figtracker_importer.orders p where p.id = order_id and p.user_id = auth.uid())
);
create policy order_history_owner on figtracker_importer.order_status_history for select to authenticated using (
    exists (select from figtracker_importer.orders p where p.id = order_id and p.user_id = auth.uid())
);

create function public.figtracker_my_orders() returns jsonb
language sql stable security definer set search_path = '' as $$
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
    where p.user_id = figtracker_importer.require_app_user()
$$;

create function public.figtracker_register_my_order(order_id uuid, draft jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
    owner_id uuid := figtracker_importer.require_app_user();
    store_key uuid;
    store_name text := nullif(btrim(draft->>'store'), '');
    order_currency text := nullif(draft->>'currency', '');
    existing_owner uuid;
    deposit numeric := nullif(draft->>'deposit', '')::numeric;
    item record;
begin
    if owner_id is null then raise exception 'Authentication required' using errcode = '42501'; end if;
    if jsonb_typeof(draft->'items') is distinct from 'array'
       or jsonb_array_length(draft->'items') not between 1 and 50 then
        raise exception 'Order requires 1 to 50 items' using errcode = '23514';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(order_id::text, 0));
    select user_id into existing_owner from figtracker_importer.orders where id = order_id;
    if found then
        if existing_owner is distinct from owner_id then raise exception 'Order unavailable' using errcode = '42501'; end if;
        return order_id;
    end if;

    if store_name is not null then
        insert into figtracker_importer.order_stores(user_id, name) values(owner_id, store_name)
        on conflict (user_id, name) do update set name = excluded.name returning id into store_key;
    end if;

    insert into figtracker_importer.orders (
        id, user_id, store_id, order_number, reserved_on, expected_payment_on, expected_delivery_on,
        currency, shipping, import_cost, additional_cost, notes
    ) values (
        order_id, owner_id, store_key, nullif(draft->>'orderNumber', ''),
        (draft->>'reservedOn')::date, nullif(draft->>'expectedPaymentOn', '')::date,
        nullif(draft->>'expectedDeliveryOn', '')::date, order_currency,
        nullif(draft->>'shipping', '')::numeric, nullif(draft->>'importCost', '')::numeric,
        nullif(draft->>'additionalCost', '')::numeric, nullif(draft->>'notes', '')
    );

    for item in select * from jsonb_to_recordset(draft->'items') as i(
        "figureId" uuid, "releaseDate" text, "releaseRegion" text, quantity integer, "unitPrice" numeric
    ) loop
        if not exists (select from figtracker_importer.figures f where f.id = item."figureId" and f.is_hidden = false)
           or (item."unitPrice" is not null and order_currency is null) then
            raise exception 'Invalid figure or price currency' using errcode = '23514';
        end if;
        insert into figtracker_importer.order_items(order_id, figure_id, release_date, release_region, quantity, unit_price)
        values(order_id, item."figureId", item."releaseDate", item."releaseRegion", item.quantity, item."unitPrice");
    end loop;

    if deposit is not null and deposit <> 0 then
        if order_currency is null then raise exception 'Deposit requires currency' using errcode = '23514'; end if;
        insert into figtracker_importer.order_payments(id, order_id, paid_on, amount)
        values(gen_random_uuid(), order_id, (draft->>'reservedOn')::date, deposit);
    end if;

    insert into figtracker_importer.order_status_history(order_id, status) values(order_id, 'PREORDERED');
    return order_id;
end
$$;

create function public.figtracker_advance_my_order(
    target_order uuid, next_status text, carrier_name text default null, tracking text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
    current_status figtracker_importer.order_status;
    allowed text[];
begin
    select status into current_status from figtracker_importer.orders
    where id = target_order and user_id = figtracker_importer.require_app_user() for update;
    if not found then raise exception 'Order unavailable' using errcode = '42501'; end if;
    if current_status::text = next_status then return; end if;
    allowed := case current_status
        when 'PREORDERED' then array['PENDING_PAYMENT', 'PAID', 'PREPARING_SHIPMENT', 'CANCELLED']
        when 'PENDING_PAYMENT' then array['PAID', 'PREPARING_SHIPMENT', 'CANCELLED']
        when 'PAID' then array['PREPARING_SHIPMENT', 'SHIPPED', 'CANCELLED']
        when 'PREPARING_SHIPMENT' then array['SHIPPED', 'RECEIVED', 'CANCELLED']
        when 'SHIPPED' then array['RECEIVED']
        else array[]::text[]
    end;
    if not coalesce(next_status = any(allowed), false) then
        raise exception 'Invalid order transition' using errcode = '23514';
    end if;
    update figtracker_importer.orders set status = next_status::figtracker_importer.order_status,
        carrier = coalesce(nullif(btrim(carrier_name), ''), carrier),
        tracking_number = coalesce(nullif(btrim(tracking), ''), tracking_number)
    where id = target_order and user_id = figtracker_importer.require_app_user();
    insert into figtracker_importer.order_status_history(order_id, status)
        values(target_order, next_status::figtracker_importer.order_status);
end
$$;

create function public.figtracker_pay_my_order(
    target_order uuid, payment_id uuid, amount numeric, paid_on date, notes text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
    current_order figtracker_importer.orders%rowtype;
begin
    select * into current_order from figtracker_importer.orders
    where id = target_order and user_id = figtracker_importer.require_app_user() for update;
    if not found then raise exception 'Order unavailable' using errcode = '42501'; end if;
    if current_order.currency is null or current_order.status = 'CANCELLED' then
        raise exception 'Order cannot accept payments' using errcode = '23514';
    end if;
    insert into figtracker_importer.order_payments(id, order_id, paid_on, amount, notes)
    values(payment_id, target_order, paid_on, amount, notes)
    on conflict (id) do nothing;
end
$$;

create function public.figtracker_collect_order_item(target_item uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
    owner_id uuid := figtracker_importer.require_app_user();
    received record;
    single_item boolean;
begin
    select i.order_id, i.figure_id, i.unit_price, i.quantity, p.currency, p.shipping, p.import_cost,
           p.reserved_on, p.notes, s.name as store
      into received
    from figtracker_importer.order_items i
    join figtracker_importer.orders p on p.id = i.order_id
    left join figtracker_importer.order_stores s on s.id = p.store_id
    where i.id = target_item and p.user_id = owner_id and p.status = 'RECEIVED'
    for update of i, p;
    if not found then raise exception 'Received order item unavailable' using errcode = '42501'; end if;

    insert into figtracker_importer.order_collection_receipts(order_item_id, user_id)
        values(target_item, owner_id) on conflict do nothing;
    if not found then return false; end if;

    select count(*) = 1 into single_item from figtracker_importer.order_items
        where order_id = received.order_id;
    perform public.figtracker_save_my_acquisition(received.figure_id, jsonb_build_object(
        'purchasePrice', received.unit_price * received.quantity,
        'currency', received.currency, 'purchaseDate', received.reserved_on,
        'sellerName', left(received.store, 120), 'notes', left(received.notes, 2000),
        'shippingCost', case when single_item then received.shipping end,
        'importCost', case when single_item then received.import_cost end
    ), true);
    return true;
end
$$;

revoke all on function public.figtracker_my_orders(),
    public.figtracker_register_my_order(uuid,jsonb),
    public.figtracker_advance_my_order(uuid,text,text,text),
    public.figtracker_pay_my_order(uuid,uuid,numeric,date,text),
    public.figtracker_collect_order_item(uuid) from public, anon, authenticated;
grant execute on function public.figtracker_my_orders(),
    public.figtracker_register_my_order(uuid,jsonb),
    public.figtracker_advance_my_order(uuid,text,text,text),
    public.figtracker_pay_my_order(uuid,uuid,numeric,date,text),
    public.figtracker_collect_order_item(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
