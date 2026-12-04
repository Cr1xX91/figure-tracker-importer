begin;

create function public.figtracker_edit_my_order(target_order uuid, changes jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
    owner_id uuid := figtracker_importer.require_app_user();
    store_name text := nullif(btrim(changes->>'store'), '');
    store_key uuid;
begin
    perform from figtracker_importer.orders where id = target_order and user_id = owner_id
        and status not in ('CANCELLED', 'RECEIVED') for update;
    if not found then raise exception 'Order unavailable for editing' using errcode = '42501'; end if;

    if store_name is not null then
        insert into figtracker_importer.order_stores(user_id, name) values(owner_id, store_name)
        on conflict (user_id, name) do update set name = excluded.name returning id into store_key;
    end if;

    update figtracker_importer.orders set store_id = store_key,
        order_number = nullif(changes->>'orderNumber', ''),
        expected_payment_on = nullif(changes->>'expectedPaymentOn', '')::date,
        expected_delivery_on = nullif(changes->>'expectedDeliveryOn', '')::date,
        carrier = nullif(btrim(changes->>'carrier'), ''),
        tracking_number = nullif(btrim(changes->>'trackingNumber'), ''),
        notes = nullif(changes->>'notes', '')
    where id = target_order and user_id = owner_id;
end
$$;

revoke all on function public.figtracker_edit_my_order(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.figtracker_edit_my_order(uuid,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
