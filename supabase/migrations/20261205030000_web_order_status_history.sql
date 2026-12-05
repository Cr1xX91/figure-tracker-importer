begin;

create or replace function public.figtracker_my_orders() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare owner_id uuid := figtracker_importer.require_active_order_reader();
begin
    return (
        select coalesce(jsonb_agg(jsonb_build_object(
            'id', p.id, 'store', s.name, 'orderNumber', p.order_number, 'reservedOn', p.reserved_on,
            'createdAt', p.created_at,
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
            ) order by t.paid_on, t.id), '[]'::jsonb) from figtracker_importer.order_payments t where t.order_id = p.id),
            'statusHistory', (select coalesce(jsonb_agg(jsonb_build_object(
                'status', h.status, 'changedAt', h.changed_at
            ) order by h.changed_at, h.id), '[]'::jsonb)
            from figtracker_importer.order_status_history h where h.order_id = p.id)
        ) order by p.reserved_on desc, p.id), '[]'::jsonb)
        from figtracker_importer.orders p
        left join figtracker_importer.order_stores s on s.id = p.store_id
        where p.user_id = owner_id
    );
end;
$$;

notify pgrst, 'reload schema';
commit;
