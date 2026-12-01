begin;

alter table figtracker_importer.figures add column is_hidden boolean not null default false;

create or replace function figtracker_importer.figtracker_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
    select coalesce(jsonb_agg(to_jsonb(catalog) order by catalog.id), '[]'::jsonb)
    from (
        SELECT f.id, f.is_hidden AS "isHidden", category.name AS category, classification.name AS line, origin.name AS origin,
                 scale.name AS scale, version.name AS version,
                 ARRAY(SELECT c.name
                       FROM figtracker_importer.figure_characters link
                       JOIN figtracker_importer.characters c ON c.id = link.character_id
                       WHERE link.figure_id = f.id ORDER BY c.id) AS characters,
                 ARRAY(SELECT company.name
                       FROM figtracker_importer.figure_companies link
                       JOIN figtracker_importer.companies company ON company.id = link.company_id
                       WHERE link.figure_id = f.id ORDER BY company.name) AS brands,
                 ARRAY(SELECT concat_ws(' · ', a.name, a.role)
                       FROM figtracker_importer.figure_artists link
                       JOIN figtracker_importer.artists a ON a.id = link.artist_id
                       WHERE link.figure_id = f.id ORDER BY a.name, a.role) AS artists,
                 ARRAY(SELECT m.name
                       FROM figtracker_importer.figure_materials link
                       JOIN figtracker_importer.materials m ON m.id = link.material_id
                       WHERE link.figure_id = f.id ORDER BY m.name) AS materials,
                 f.cover_image AS "coverImage", f.cover_image AS image, f.images, COALESCE(f.releases, '') AS releases,
                 f.stats -> 'ownedBy' AS "ownedBy"
          FROM figtracker_importer.figures f
          JOIN figtracker_importer.categories category ON category.id = f.category_id
          JOIN figtracker_importer.classifications classification ON classification.id = f.classification_id
          JOIN figtracker_importer.origins origin ON origin.id = f.origin_id
          LEFT JOIN figtracker_importer.scales scale ON scale.id = f.scale_id
          LEFT JOIN figtracker_importer.versions version ON version.id = f.version_id
    ) catalog;
$$;

create or replace function public.figtracker_get_edit(figure_uuid uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
    figure figtracker_importer.figures%rowtype;
    options jsonb := '{}'::jsonb;
    catalog record;
    entries jsonb;
begin
    if not public.figtracker_can_edit() then
        raise insufficient_privilege using message = 'Editor access required';
    end if;
    if figure_uuid is not null then
        select * into strict figure from figtracker_importer.figures where id = figure_uuid;
    end if;

    for catalog in select * from (values
        ('category', 'categories'), ('line', 'classifications'), ('origin', 'origins'),
        ('scale', 'scales'), ('version', 'versions'), ('brands', 'companies'),
        ('characters', 'characters'), ('artists', 'artists'), ('materials', 'materials')
    ) as catalogs(key, table_name) loop
        execute format(
            'select coalesce(jsonb_agg(jsonb_build_object(''id'', id::text, ''name'', %s) order by name, id), ''[]'')
                from figtracker_importer.%I',
            case when catalog.key = 'artists' then 'concat_ws('' · '', name, role)' else 'name' end,
            catalog.table_name
        ) into entries;
        options := options || jsonb_build_object(catalog.key, entries);
    end loop;

    return jsonb_build_object('options', options, 'values', jsonb_build_object(
        'category', coalesce(figure.category_id::text, ''), 'line', coalesce(figure.classification_id::text, ''),
        'origin', coalesce(figure.origin_id::text, ''), 'scale', coalesce(figure.scale_id::text, ''),
        'version', coalesce(figure.version_id::text, ''), 'releases', coalesce(figure.releases, ''),
        'images', coalesce(figure.images, '{}'::text[]), 'coverImage', figure.cover_image,
        'brands', array(select company_id::text from figtracker_importer.figure_companies where figure_id = figure_uuid order by company_id),
        'characters', array(select character_id::text from figtracker_importer.figure_characters where figure_id = figure_uuid order by character_id),
        'artists', array(select artist_id::text from figtracker_importer.figure_artists where figure_id = figure_uuid order by artist_id),
        'materials', array(select material_id::text from figtracker_importer.figure_materials where figure_id = figure_uuid order by material_id)
    ));
end;
$$;

create or replace function public.figtracker_catalog() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    if not public.figtracker_can_edit() then raise insufficient_privilege; end if;
    return jsonb_path_query_array(figtracker_importer.figtracker_catalog(), '$[*] ? (@.isHidden == false)');
end;
$$;

create function public.figtracker_manage_catalog() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    if not public.figtracker_can_edit() then raise insufficient_privilege; end if;
    return figtracker_importer.figtracker_catalog();
end;
$$;

create function public.figtracker_set_visibility(figure_uuid uuid, hidden boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
    if not public.figtracker_can_edit() then raise insufficient_privilege; end if;
    update figtracker_importer.figures set is_hidden = hidden where id = figure_uuid;
    if not found then raise no_data_found; end if;
    return hidden;
end;
$$;

create function public.figtracker_create_figure(changes jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
    figure_uuid uuid := gen_random_uuid();
begin
    if not public.figtracker_can_edit() then raise insufficient_privilege; end if;
    perform pg_advisory_xact_lock(hashtextextended('figtracker_importer.catalog', 0));
    insert into figtracker_importer.figures (id, category_id, classification_id, origin_id)
    values (figure_uuid, (changes->>'category')::bigint, (changes->>'line')::bigint, (changes->>'origin')::bigint);
    perform public.figtracker_save_edit(figure_uuid, changes);
    return figure_uuid;
end;
$$;

revoke all on function public.figtracker_manage_catalog(), public.figtracker_set_visibility(uuid, boolean),
    public.figtracker_create_figure(jsonb) from public, anon, authenticated;
grant execute on function public.figtracker_manage_catalog(), public.figtracker_set_visibility(uuid, boolean),
    public.figtracker_create_figure(jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
