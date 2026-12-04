begin;

create function public.figtracker_web_releases() returns jsonb
language sql stable security invoker set search_path = '' as $$
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', item->'id', 'characters', item->'characters',
        'brands', item->'brands', 'category', item->'category',
        'line', item->'line', 'origin', item->'origin', 'scale', item->'scale',
        'cover', coalesce(nullif(item->>'coverImage', ''), nullif(item->>'image', ''),
                          nullif(item->'images'->>0, '')),
        'releases', item->>'releases'
    ) order by item->>'id'), '[]'::jsonb)
    from jsonb_array_elements(public.figtracker_app_catalog()) item
    where coalesce(item->>'releases', '') ~ '[0-9]{4}-[0-9]{2}|[0-9]{1,2}/[0-9]{4}'
      and coalesce((item->>'isHidden')::boolean, false) = false
$$;

revoke all on function public.figtracker_web_releases() from public;
grant execute on function public.figtracker_web_releases() to anon, authenticated;
notify pgrst, 'reload schema';
commit;
