begin;

alter table figtracker_importer.personal_figures
    add column purchase_price numeric,
    add column currency text,
    add column shipping_cost numeric,
    add column import_cost numeric,
    add column purchase_date date,
    add column seller_name text,
    add column condition text,
    add column notes text,
    add column acquisition_updated_at timestamptz,
    add constraint personal_figures_acquisition_amounts check (
        (purchase_price is null or (purchase_price between 0 and 9999999999.9999 and scale(purchase_price) <= 4))
        and (shipping_cost is null or (shipping_cost between 0 and 9999999999.9999 and scale(shipping_cost) <= 4))
        and (import_cost is null or (import_cost between 0 and 9999999999.9999 and scale(import_cost) <= 4))
    ),
    add constraint personal_figures_acquisition_currency check (
        currency = any(regexp_split_to_array(trim($currencies$
AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND
BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUC CUP CVE CZK
DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD
HKD HNL HRK HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF
KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP
MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP
PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SLL SOS
SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD
UYU UZS VES VND VUV WST XAF XCD XCG XDR XOF XPF XSU YER ZAR ZMW ZWG ZWL
$currencies$), '\s+'))
    ),
    add constraint personal_figures_acquisition_text check (
        char_length(seller_name) <= 120 and char_length(notes) <= 2000
    ),
    add constraint personal_figures_acquisition_condition check (condition in ('new', 'used', 'damaged')),
    add constraint personal_figures_acquisition_collection_only check (
        list_name = 'collection' or num_nonnulls(
            purchase_price, currency, shipping_cost, import_cost, purchase_date,
            seller_name, condition, notes, acquisition_updated_at
        ) = 0
    );

create policy personal_figures_owner on figtracker_importer.personal_figures
    for all to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

create function public.figtracker_my_acquisition(target_figure uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare account_id uuid := figtracker_importer.require_app_user();
begin
    return (
        select jsonb_build_object(
            'purchasePrice', purchase_price::text, 'currency', currency,
            'shippingCost', shipping_cost::text, 'importCost', import_cost::text,
            'purchaseDate', purchase_date, 'sellerName', seller_name,
            'condition', condition, 'notes', notes
        )
        from figtracker_importer.personal_figures
        where user_id = account_id and figure_id = target_figure and list_name = 'collection'
    );
end;
$$;

create function public.figtracker_save_my_acquisition(target_figure uuid, acquisition jsonb, adding boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare account_id uuid := figtracker_importer.require_app_user();
begin
    if adding is null or (acquisition is not null and jsonb_typeof(acquisition) <> 'object') then
        raise invalid_parameter_value;
    end if;
    if adding then
        insert into figtracker_importer.personal_figures(user_id, figure_id, list_name)
        select account_id, id, 'collection' from figtracker_importer.figures
        where id = target_figure and not is_hidden
        on conflict do nothing;
        if not found then
            if not exists (select 1 from figtracker_importer.figures where id = target_figure and not is_hidden) then
                raise no_data_found;
            end if;
            return;
        end if;
    end if;
    if acquisition is null and adding then return; end if;

    update figtracker_importer.personal_figures set
        purchase_price = (acquisition ->> 'purchasePrice')::numeric,
        currency = acquisition ->> 'currency',
        shipping_cost = (acquisition ->> 'shippingCost')::numeric,
        import_cost = (acquisition ->> 'importCost')::numeric,
        purchase_date = (acquisition ->> 'purchaseDate')::date,
        seller_name = acquisition ->> 'sellerName',
        condition = acquisition ->> 'condition',
        notes = acquisition ->> 'notes',
        acquisition_updated_at = now()
    where user_id = account_id and figure_id = target_figure and list_name = 'collection';
    if not found then raise no_data_found; end if;
end;
$$;

revoke all on function public.figtracker_my_acquisition(uuid), public.figtracker_save_my_acquisition(uuid,jsonb,boolean)
    from public, anon, authenticated;
grant execute on function public.figtracker_my_acquisition(uuid), public.figtracker_save_my_acquisition(uuid,jsonb,boolean)
    to authenticated;

notify pgrst, 'reload schema';
commit;
