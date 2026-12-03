begin;

create or replace function public.figtracker_my_statistics(after_figure uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
    account_id uuid := auth.uid();
begin
    if not exists (
        select from figtracker_importer.app_users
        where user_id = account_id and banned_at is null
    ) then
        raise insufficient_privilege using message = 'Active FigTracker account required';
    end if;

    return (
        with owned as materialized (
            select p.*
            from figtracker_importer.personal_figures p
            join figtracker_importer.figures f on f.id = p.figure_id
            where p.user_id = account_id and p.list_name = 'collection'
              and not f.is_hidden
              and (after_figure is null or p.figure_id > after_figure)
            order by p.figure_id
            limit 250
        ), brands as (
            select l.figure_id, array_agg(distinct c.name order by c.name) as names
            from owned p
            join figtracker_importer.figure_companies l on l.figure_id = p.figure_id
            join figtracker_importer.companies c on c.id = l.company_id
            group by l.figure_id
        ), characters as (
            select l.figure_id, array_agg(distinct c.name order by c.name) as names
            from owned p
            join figtracker_importer.figure_characters l on l.figure_id = p.figure_id
            join figtracker_importer.characters c on c.id = l.character_id
            group by l.figure_id
        )
        select coalesce(jsonb_agg(jsonb_build_object(
            'id', f.id, 'brands', coalesce(b.names, array[]::text[]),
            'characters', coalesce(ch.names, array[]::text[]),
            'category', category.name, 'line', classification.name,
            'origin', origin.name, 'scale', scale.name, 'cover', f.cover_image,
            'addedDate', (p.added_at at time zone 'UTC')::date,
            'purchaseDate', p.purchase_date, 'purchasePrice', p.purchase_price::text,
            'shippingCost', p.shipping_cost::text, 'importCost', p.import_cost::text,
            'currency', p.currency, 'sellerName', p.seller_name, 'condition', p.condition
        ) order by f.id), '[]'::jsonb)
        from owned p
        join figtracker_importer.figures f on f.id = p.figure_id
        join figtracker_importer.categories category on category.id = f.category_id
        join figtracker_importer.classifications classification on classification.id = f.classification_id
        join figtracker_importer.origins origin on origin.id = f.origin_id
        left join figtracker_importer.scales scale on scale.id = f.scale_id
        left join brands b on b.figure_id = f.id
        left join characters ch on ch.figure_id = f.id
    );
end;
$$;

revoke all on function public.figtracker_my_statistics(uuid) from public, anon, authenticated;
grant execute on function public.figtracker_my_statistics(uuid) to authenticated;
notify pgrst, 'reload schema';

commit;
