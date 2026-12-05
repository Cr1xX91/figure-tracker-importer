begin;

create or replace function public.figtracker_register_my_order(order_id uuid, draft jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
    owner_id uuid := figtracker_importer.require_app_user();
    store_key uuid;
    store_name text := nullif(btrim(draft->>'store'), '');
    order_currency text := nullif(draft->>'currency', '');
    existing_owner uuid;
    deposit numeric := nullif(draft->>'deposit', '')::numeric;
    item record;
    mode text := coalesce(draft->>'mode', 'order');
    start_status figtracker_importer.order_status :=
        case when mode = 'order' then 'PENDING_PAYMENT'::figtracker_importer.order_status
             else 'PREORDERED'::figtracker_importer.order_status end;
    today date := (statement_timestamp() at time zone 'UTC')::date;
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

    if mode not in ('order', 'preorder') then
        raise exception 'Invalid order mode' using errcode = '23514';
    end if;

    if store_name is not null then
        insert into figtracker_importer.order_stores(user_id, name) values(owner_id, store_name)
        on conflict (user_id, name) do update set name = excluded.name returning id into store_key;
    end if;

    insert into figtracker_importer.orders (
        id, user_id, store_id, order_number, reserved_on, expected_payment_on, expected_delivery_on,
        currency, shipping, import_cost, additional_cost, notes, status
    ) values (
        order_id, owner_id, store_key, nullif(draft->>'orderNumber', ''),
        (draft->>'reservedOn')::date, nullif(draft->>'expectedPaymentOn', '')::date,
        nullif(draft->>'expectedDeliveryOn', '')::date, order_currency,
        nullif(draft->>'shipping', '')::numeric, nullif(draft->>'importCost', '')::numeric,
        nullif(draft->>'additionalCost', '')::numeric, nullif(draft->>'notes', ''), start_status
    );

    for item in select * from jsonb_to_recordset(draft->'items') as i(
        "figureId" uuid, "releaseDate" text, "releaseRegion" text, quantity integer, "unitPrice" numeric
    ) loop
        if not exists (select from figtracker_importer.figures f where f.id = item."figureId" and f.is_hidden = false)
           or (item."unitPrice" is not null and order_currency is null) then
            raise exception 'Invalid figure or price currency' using errcode = '23514';
        end if;
        if mode = 'preorder' then
            -- Month precision is eligible only from the next month onward.
            if item."releaseDate" is null
               or item."releaseDate" !~ '^[0-9]{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?$'
               or item."releaseDate" <= left(to_char(today, 'YYYY-MM-DD'), length(item."releaseDate")) then
                raise exception 'Preorder requires a future release' using errcode = '23514';
            end if;
            begin
                if length(item."releaseDate") = 10 then
                    perform item."releaseDate"::date;
                end if;
            exception when datetime_field_overflow then
                raise exception 'Invalid release date' using errcode = '23514';
            end;
            if not exists (
                select 1
                from figtracker_importer.figures f
                cross join lateral regexp_split_to_table(f.releases, E'\n') r(line)
                cross join lateral (
                    select regexp_match(btrim(r.line), '^([0-9]{4}-[0-9]{2}(?:-[0-9]{2})?)(?=[[:space:]·•(]|$)') as iso,
                           regexp_match(btrim(r.line), '^([0-9]{1,2})(?:/([0-9]{1,2}))?/([0-9]{4})(?=[[:space:]·•(]|$)') as legacy
                ) parts
                where f.id = item."figureId"
                  and coalesce(
                      parts.iso[1],
                      parts.legacy[3] || '-' || lpad(parts.legacy[1], 2, '0') ||
                      coalesce('-' || lpad(parts.legacy[2], 2, '0'), '')
                  ) = item."releaseDate"
                  and substring(r.line from '\(([^()]+)\)') is not distinct from item."releaseRegion"
            ) then
                raise exception 'Preorder release not found in the catalog' using errcode = '23514';
            end if;
        end if;
        insert into figtracker_importer.order_items(order_id, figure_id, release_date, release_region, quantity, unit_price)
        values(order_id, item."figureId", item."releaseDate", item."releaseRegion", item.quantity, item."unitPrice");
    end loop;

    if deposit is not null and deposit <> 0 then
        if order_currency is null then raise exception 'Deposit requires currency' using errcode = '23514'; end if;
        insert into figtracker_importer.order_payments(id, order_id, paid_on, amount)
        values(gen_random_uuid(), order_id, (draft->>'reservedOn')::date, deposit);
    end if;

    insert into figtracker_importer.order_status_history(order_id, status) values(order_id, start_status);
    return order_id;
end
$$;

notify pgrst, 'reload schema';
commit;
