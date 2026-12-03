begin;

create function public.figtracker_web_catalog(
    q text default '', page integer default 1, sort text default 'default',
    category text default null, brand text default null, scale text default null,
    line text default null, origin text default null, ids text default null,
    detail uuid default null, artwork boolean default false
) returns jsonb
language sql stable security invoker set search_path = '' as $$
    with figures as materialized (
        select item,
            coalesce(nullif(item->>'coverImage',''), nullif(item->>'image',''),
                     nullif(item->'images'->>0,'')) as cover,
            (select string_agg(character, ', ') from jsonb_array_elements_text(item->'characters') character) as title,
            regexp_match(item->>'releases', '(?:^|[[:space:]•])(?:(\d{1,2})/)?(0?[1-9]|1[0-2])/(\d{4})(?!\d)') as released
        from jsonb_array_elements(public.figtracker_app_catalog()) item
    ), cards as materialized (
        select *, jsonb_build_object('id', item->'id', 'characters', item->'characters',
            'brands', item->'brands', 'category', item->'category', 'line', item->'line',
            'origin', item->'origin', 'scale', item->'scale', 'cover', cover) as card
        from figures
    ), matched as (
        select *, row_number() over (order by
            case when sort = 'nameAsc' then lower(title) end asc,
            case when sort = 'nameDesc' then lower(title) end desc,
            case when sort = 'brand' then lower(item->'brands'->>0) end asc,
            case when sort = 'releaseAsc' then released[3]::int * 10000 + released[2]::int * 100 + coalesce(released[1]::int,0) end asc nulls last,
            case when sort = 'releaseDesc' then released[3]::int * 10000 + released[2]::int * 100 + coalesce(released[1]::int,0) end desc nulls last,
            item->>'id') as position
        from cards
        where (category is null or item->>'category' = category)
          and (brand is null or item->'brands' ? brand)
          and (scale is null or item->>'scale' = scale)
          and (line is null or item->>'line' = line)
          and (origin is null or item->>'origin' = origin)
          and not exists (
              select from regexp_split_to_table(lower(normalize(trim(left(coalesce(q,''),100)), NFD)), '[[:space:]]+') word
              where strpos(
                regexp_replace(lower(normalize(concat_ws(' ', title, item->'brands', item->>'category',
                  item->>'line', item->>'origin', item->>'scale', item->>'version', item->'artists', item->'materials'), NFD)), '[̀-ͯ]', '', 'g'),
                regexp_replace(word, '[̀-ͯ]', '', 'g')
              ) = 0
          )
    ), facets as (
        select jsonb_object_agg(key, labels) as value
        from (
            select key, coalesce(jsonb_agg(distinct label order by label) filter (where label <> ''), '[]'::jsonb) as labels
            from unnest(array['category','brand','scale','line','origin']) key
            left join figures on true
            left join lateral jsonb_array_elements_text(case when key='brand' then item->'brands' else jsonb_build_array(item->>key) end) label on true
            group by key
        ) keys
    )
    select case
        when detail is not null then (select item from figures where item->>'id' = detail::text)
        when artwork then (select coalesce(jsonb_agg(cover), '[]'::jsonb) from (
            select distinct cover from figures
            where item->>'origin' in ('Pocket Monsters', 'Yu-Gi-Oh! Duel Monsters', 'Shaman King')
              and item->>'line' in ('ARTFX J', 'Pokémon Center Original Figure')
              and cover like 'https://%'
            order by cover limit 12
        ) eligible)
        when ids is not null then jsonb_build_object('figures', (select coalesce(jsonb_agg(card order by item->>'id'), '[]'::jsonb)
            from cards where item->>'id' = any((string_to_array(ids, ','))[1:50])), 'hasNext', false)
        else (select jsonb_build_object(
            'figures', coalesce(jsonb_agg(card order by position) filter (
                where position > (greatest(1,least(page,1000000))-1)*24 and position <= greatest(1,least(page,1000000))*24
            ), '[]'::jsonb),
            'total', count(*), 'hasNext', count(*) > greatest(1,least(page,1000000))*24, 'facets', (select value from facets))
            from matched)
        end
$$;

revoke all on function public.figtracker_web_catalog(text,integer,text,text,text,text,text,text,text,uuid,boolean) from public;
grant execute on function public.figtracker_web_catalog(text,integer,text,text,text,text,text,text,text,uuid,boolean) to anon, authenticated;
create function public.figtracker_web_figure(detail uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
    select public.figtracker_web_catalog(detail => detail)
$$;

create function public.figtracker_web_artwork() returns jsonb
language sql stable security invoker set search_path = '' as $$
    select public.figtracker_web_catalog(artwork => true)
$$;

revoke all on function public.figtracker_web_figure(uuid), public.figtracker_web_artwork() from public;
grant execute on function public.figtracker_web_figure(uuid), public.figtracker_web_artwork() to anon, authenticated;
notify pgrst, 'reload schema';
commit;
