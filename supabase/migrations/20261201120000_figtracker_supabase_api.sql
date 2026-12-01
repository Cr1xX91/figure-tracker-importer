begin;

create table figtracker_importer.editors (
    user_id uuid primary key references auth.users(id) on delete cascade
);
alter table figtracker_importer.editors enable row level security;
revoke all on figtracker_importer.editors from public, anon, authenticated;

create function public.figtracker_can_edit() returns boolean
language sql stable security definer set search_path = '' as $$
    select exists (
        select 1 from figtracker_importer.editors where user_id = auth.uid()
    );
$$;

create function public.figtracker_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
    select coalesce(jsonb_agg(to_jsonb(catalog) order by catalog.id), '[]'::jsonb)
    from (
        SELECT f.id, category.name AS category, classification.name AS line, origin.name AS origin,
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

create function public.figtracker_get_edit(figure_uuid uuid) returns jsonb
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
    select * into strict figure from figtracker_importer.figures where id = figure_uuid;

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
        'category', figure.category_id::text, 'line', figure.classification_id::text,
        'origin', figure.origin_id::text, 'scale', coalesce(figure.scale_id::text, ''),
        'version', coalesce(figure.version_id::text, ''), 'releases', coalesce(figure.releases, ''),
        'images', figure.images, 'coverImage', figure.cover_image,
        'brands', array(select company_id::text from figtracker_importer.figure_companies where figure_id = figure_uuid order by company_id),
        'characters', array(select character_id::text from figtracker_importer.figure_characters where figure_id = figure_uuid order by character_id),
        'artists', array(select artist_id::text from figtracker_importer.figure_artists where figure_id = figure_uuid order by artist_id),
        'materials', array(select material_id::text from figtracker_importer.figure_materials where figure_id = figure_uuid order by material_id)
    ));
end;
$$;

create function public.figtracker_save_edit(figure_uuid uuid, changes jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
    gallery text[];
    cover text;
    relation record;
    ids bigint[];
begin
    if not public.figtracker_can_edit() then
        raise insufficient_privilege using message = 'Editor access required';
    end if;
    if jsonb_typeof(changes) is distinct from 'object' or
        not (changes ?& array['category','line','origin','scale','version','releases','images','coverImage','brands','characters','artists','materials']) or
        jsonb_typeof(changes->'releases') is distinct from 'string' or length(changes->>'releases') > 32000 or
        jsonb_typeof(changes->'images') is distinct from 'array' or jsonb_array_length(changes->'images') > 250
    then
        raise invalid_parameter_value using message = 'Invalid figure fields';
    end if;

    gallery := array(select jsonb_array_elements_text(changes->'images'));
    cover := changes->>'coverImage';
    if exists (select 1 from unnest(gallery) url where url is null or length(url) > 2048
        or url !~* '^https://[^/@[:space:][:cntrl:]]+([/?#].*)?$'
        or url ~ '[[:space:][:cntrl:]]' or strpos(url, chr(92)) > 0)
        or cardinality(gallery) <> (select count(distinct url) from unnest(gallery) url)
        or (cover is not null and not (cover = any(gallery)))
    then
        raise invalid_parameter_value using message = 'Invalid gallery or cover';
    end if;

    perform pg_advisory_xact_lock(hashtextextended('figtracker_importer.catalog', 0));
    update figtracker_importer.figures set
        category_id = (changes->>'category')::bigint, classification_id = (changes->>'line')::bigint,
        origin_id = (changes->>'origin')::bigint, scale_id = nullif(changes->>'scale','')::bigint,
        version_id = nullif(changes->>'version','')::bigint, releases = nullif(changes->>'releases',''),
        images = gallery, cover_image = cover
    where id = figure_uuid;
    if not found then raise no_data_found; end if;

    for relation in select * from (values
        ('brands', 'figure_companies', 'company_id'), ('characters', 'figure_characters', 'character_id'),
        ('artists', 'figure_artists', 'artist_id'), ('materials', 'figure_materials', 'material_id')
    ) as relations(key, table_name, column_name) loop
        if jsonb_typeof(changes->relation.key) is distinct from 'array' or jsonb_array_length(changes->relation.key) > 1000
            or exists (select 1 from jsonb_array_elements_text(changes->relation.key) item where item is null)
        then
            raise invalid_parameter_value using message = 'Invalid figure relations';
        end if;
        ids := array(select distinct item::bigint from jsonb_array_elements_text(changes->relation.key) item);
        execute format('delete from figtracker_importer.%I where figure_id = $1 and not (%I = any($2))',
            relation.table_name, relation.column_name) using figure_uuid, ids;
        execute format('insert into figtracker_importer.%I (figure_id, %I) select $1, unnest($2) on conflict do nothing',
            relation.table_name, relation.column_name) using figure_uuid, ids;
    end loop;
end;
$$;

create function public.figtracker_set_cover(figure_uuid uuid, image_url text) returns text
language plpgsql security definer set search_path = '' as $$
begin
    if not public.figtracker_can_edit() then
        raise insufficient_privilege using message = 'Editor access required';
    end if;
    update figtracker_importer.figures set cover_image = image_url
    where id = figure_uuid and image_url = any(images);
    if not found then raise invalid_parameter_value using message = 'This image is not in the gallery'; end if;
    return image_url;
end;
$$;

revoke all on function public.figtracker_catalog(), public.figtracker_can_edit(), public.figtracker_get_edit(uuid),
    public.figtracker_save_edit(uuid,jsonb), public.figtracker_set_cover(uuid,text) from public, anon, authenticated;
grant execute on function public.figtracker_catalog() to anon, authenticated;
grant execute on function public.figtracker_can_edit(), public.figtracker_get_edit(uuid),
    public.figtracker_save_edit(uuid,jsonb), public.figtracker_set_cover(uuid,text) to authenticated;

notify pgrst, 'reload schema';
commit;
