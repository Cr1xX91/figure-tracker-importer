begin;

create function public.figtracker_my_acquisition_facets()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare account_id uuid := figtracker_importer.require_app_user();
begin
    return coalesce((
        select jsonb_object_agg(figure_id, jsonb_build_object(
            'currency', currency,
            'purchaseDate', purchase_date,
            'sellerName', seller_name,
            'condition', condition,
            'hasPurchaseInfo', num_nonnulls(
                purchase_price, currency, shipping_cost, import_cost,
                purchase_date, seller_name, condition, notes
            ) > 0
        ))
        from figtracker_importer.personal_figures
        where user_id = account_id and list_name = 'collection'
    ), '{}'::jsonb);
end;
$$;

revoke all on function public.figtracker_my_acquisition_facets()
    from public, anon, authenticated;
grant execute on function public.figtracker_my_acquisition_facets()
    to authenticated;

notify pgrst, 'reload schema';
commit;
