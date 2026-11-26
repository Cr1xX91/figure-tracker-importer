select pg_advisory_xact_lock(hashtextextended('figtracker_importer.catalog', 0));

create schema figtracker_next;

create table figtracker_next.artists (
    id bigint generated always as identity primary key,
    name text not null,
    role text,
    unique nulls not distinct (name, role)
);

create unique index artists_normalized_name_idx on figtracker_next.artists (lower(name), role) nulls not distinct;

create table figtracker_next.categories (
    id bigint generated always as identity primary key,
    name text not null unique
);

create unique index categories_normalized_name_idx on figtracker_next.categories (lower(name));

create table figtracker_next.characters (
    id bigint generated always as identity primary key,
    name text not null unique
);

create unique index characters_normalized_name_idx on figtracker_next.characters (lower(name));

create table figtracker_next.classifications (
    id bigint generated always as identity primary key,
    name text not null unique
);

create unique index classifications_normalized_name_idx on figtracker_next.classifications (lower(name));

create table figtracker_next.companies (
    id bigint generated always as identity primary key,
    name text not null unique
);

create unique index companies_normalized_name_idx on figtracker_next.companies (lower(name));

create table figtracker_next.materials (
    id bigint generated always as identity primary key,
    name text not null unique
);

create unique index materials_normalized_name_idx on figtracker_next.materials (lower(name));

create table figtracker_next.origins (
    id bigint generated always as identity primary key,
    name text not null unique
);

create unique index origins_normalized_name_idx on figtracker_next.origins (lower(name));

create table figtracker_next.scales (
    id bigint generated always as identity primary key,
    name text not null unique
);

create unique index scales_normalized_name_idx on figtracker_next.scales (lower(name));

create table figtracker_next.figures (
    id uuid primary key,
    category_id bigint not null references figtracker_next.categories,
    classification_id bigint not null references figtracker_next.classifications,
    origin_id bigint not null references figtracker_next.origins,
    scale_id bigint references figtracker_next.scales,
    releases text,
    images text[] not null default '{}',
    stats jsonb not null default '{}'
);

create index figures_category_idx on figtracker_next.figures (category_id);

create index figures_classification_idx on figtracker_next.figures (classification_id);

create index figures_origin_idx on figtracker_next.figures (origin_id);

create index figures_scale_idx on figtracker_next.figures (scale_id);

create table figtracker_next.figure_artists (
    figure_id uuid not null references figtracker_next.figures,
    artist_id bigint not null references figtracker_next.artists,
    primary key (figure_id, artist_id)
);
create index figure_artists_artist_idx on figtracker_next.figure_artists (artist_id);

create table figtracker_next.figure_characters (
    figure_id uuid not null references figtracker_next.figures,
    character_id bigint not null references figtracker_next.characters,
    primary key (figure_id, character_id)
);
create index figure_characters_character_idx on figtracker_next.figure_characters (character_id);

create table figtracker_next.figure_companies (
    figure_id uuid not null references figtracker_next.figures,
    company_id bigint not null references figtracker_next.companies,
    primary key (figure_id, company_id)
);
create index figure_companies_company_idx on figtracker_next.figure_companies (company_id);

create table figtracker_next.figure_materials (
    figure_id uuid not null references figtracker_next.figures,
    material_id bigint not null references figtracker_next.materials,
    primary key (figure_id, material_id)
);
create index figure_materials_material_idx on figtracker_next.figure_materials (material_id);

alter table figtracker_next.artists enable row level security;

alter table figtracker_next.categories enable row level security;

alter table figtracker_next.characters enable row level security;

alter table figtracker_next.classifications enable row level security;

alter table figtracker_next.companies enable row level security;

alter table figtracker_next.materials enable row level security;

alter table figtracker_next.origins enable row level security;

alter table figtracker_next.scales enable row level security;

alter table figtracker_next.figures enable row level security;

alter table figtracker_next.figure_artists enable row level security;

alter table figtracker_next.figure_characters enable row level security;

alter table figtracker_next.figure_companies enable row level security;

alter table figtracker_next.figure_materials enable row level security;


-- Build the replacement from the current source and established entity links.
create temporary table selected_figures on commit drop as
select f.id, f.current_revision as revision, r.payload,
       c.label as category, o.label as origin, s.label as scale,
       trim(regexp_replace(regexp_replace(
           trim(split_part(coalesce(nullif(trim(replace(r.payload->>'Classification', chr(160), ' ')), ''),
               replace(r.payload->>'Classifications', chr(160), ' ')), ',', 1)),
           '\s+as\s+Product lines?$', '', 'i'),
           '\s*\(\s*#\s*[A-Za-z0-9][A-Za-z0-9._/-]*\s*\)\s*$', '', 'i')) as classification
from figtracker_importer.figures f
join figtracker_importer.figure_revisions r on (r.figure_id,r.revision)=(f.id,f.current_revision)
join figtracker_importer.categories c on c.id=f.category_id
join figtracker_importer.figure_origins fo on (fo.figure_id,fo.revision)=(f.id,f.current_revision)
join figtracker_importer.origins o on o.id=fo.origin_id
left join figtracker_importer.scales s on s.id=f.scale_id;

insert into figtracker_next.classifications (name)
select distinct classification from selected_figures where classification <> '' order by classification;



insert into figtracker_next.categories (name) select label from figtracker_importer.categories order by id;

insert into figtracker_next.characters (name) select label from figtracker_importer.characters order by id;

insert into figtracker_next.companies (name) select label from figtracker_importer.companies order by id;

insert into figtracker_next.materials (name) select label from figtracker_importer.materials order by id;

insert into figtracker_next.origins (name) select label from figtracker_importer.origins order by id;

insert into figtracker_next.scales (name) select label from figtracker_importer.scales order by id;


insert into figtracker_next.artists (name, role)
select distinct a.label, initcap(role.label)
from figtracker_importer.figure_artists fa
join selected_figures f on (f.id,f.revision)=(fa.figure_id,fa.revision)
join figtracker_importer.artists a on a.id=fa.artist_id
left join figtracker_importer.artist_roles role on role.id=fa.role_id
order by 1,2;

insert into figtracker_next.figures (id,category_id,classification_id,origin_id,scale_id,releases,images,stats)
select f.id,c.id,cl.id,o.id,s.id,f.payload->>'Releases',
       array(select i.item->>'url'
             from jsonb_array_elements(coalesce(f.payload->'imagenes','[]'::jsonb)) with ordinality i(item,position)
             where i.item->>'url' ~* '^https?://cdn\.botwey\.com(:[0-9]+)?([/?#]|$)'
             order by i.position),
       case when jsonb_typeof(f.payload->'stats'->'Owned by')='number'
            then jsonb_build_object('ownedBy', f.payload->'stats'->'Owned by') else '{}'::jsonb end
from selected_figures f
join figtracker_next.categories c on c.name=f.category
join figtracker_next.classifications cl on cl.name=f.classification
join figtracker_next.origins o on o.name=f.origin
left join figtracker_next.scales s on s.name=f.scale;


insert into figtracker_next.figure_artists (figure_id, artist_id)
select distinct l.figure_id, replacement.id
from figtracker_importer.figure_artists l
join selected_figures f on (f.id,f.revision)=(l.figure_id,l.revision)
join figtracker_importer.artists old on old.id=l.artist_id
left join figtracker_importer.artist_roles role on role.id=l.role_id
join figtracker_next.artists replacement on replacement.name=old.label and replacement.role is not distinct from initcap(role.label);

insert into figtracker_next.figure_characters (figure_id, character_id)
select distinct l.figure_id, replacement.id
from figtracker_importer.figure_characters l
join selected_figures f on (f.id,f.revision)=(l.figure_id,l.revision)
join figtracker_importer.characters old on old.id=l.character_id

join figtracker_next.characters replacement on replacement.name=old.label;

insert into figtracker_next.figure_companies (figure_id, company_id)
select distinct l.figure_id, replacement.id
from figtracker_importer.figure_companies l
join selected_figures f on (f.id,f.revision)=(l.figure_id,l.revision)
join figtracker_importer.companies old on old.id=l.company_id

join figtracker_next.companies replacement on replacement.name=old.label;

insert into figtracker_next.figure_materials (figure_id, material_id)
select distinct l.figure_id, replacement.id
from figtracker_importer.figure_materials l
join selected_figures f on (f.id,f.revision)=(l.figure_id,l.revision)
join figtracker_importer.materials old on old.id=l.material_id

join figtracker_next.materials replacement on replacement.name=old.label;


do $$
begin
    if (select count(*) from figtracker_next.figures) <> (select count(*) from figtracker_importer.figures) then
        raise exception 'Cutover refused: figure count differs';
    end if;

    if (select count(*) from figtracker_next.figure_artists) <>
       (select count(*) from (select distinct l.figure_id,l.artist_id,l.role_id from figtracker_importer.figure_artists l
        join selected_figures f on (f.id,f.revision)=(l.figure_id,l.revision)) expected) then
        raise exception 'Cutover refused: artists links differ';
    end if;

    if (select count(*) from figtracker_next.figure_characters) <>
       (select count(*) from (select distinct l.figure_id,l.character_id from figtracker_importer.figure_characters l
        join selected_figures f on (f.id,f.revision)=(l.figure_id,l.revision)) expected) then
        raise exception 'Cutover refused: characters links differ';
    end if;

    if (select count(*) from figtracker_next.figure_companies) <>
       (select count(*) from (select distinct l.figure_id,l.company_id from figtracker_importer.figure_companies l
        join selected_figures f on (f.id,f.revision)=(l.figure_id,l.revision)) expected) then
        raise exception 'Cutover refused: companies links differ';
    end if;

    if (select count(*) from figtracker_next.figure_materials) <>
       (select count(*) from (select distinct l.figure_id,l.material_id from figtracker_importer.figure_materials l
        join selected_figures f on (f.id,f.revision)=(l.figure_id,l.revision)) expected) then
        raise exception 'Cutover refused: materials links differ';
    end if;

end $$;

-- RESTRICT rejects dependencies outside the known set instead of removing them.
drop table
    figtracker_importer.artist_roles,
    figtracker_importer.artists,
    figtracker_importer.categories,
    figtracker_importer.character_origins,
    figtracker_importer.characters,
    figtracker_importer.companies,
    figtracker_importer.company_roles,
    figtracker_importer.countries,
    figtracker_importer.currencies,
    figtracker_importer.figure_artists,
    figtracker_importer.figure_characters,
    figtracker_importer.figure_companies,
    figtracker_importer.figure_external_references,
    figtracker_importer.figure_external_stats,
    figtracker_importer.figure_images,
    figtracker_importer.figure_materials,
    figtracker_importer.figure_origins,
    figtracker_importer.figure_product_lines,
    figtracker_importer.figure_releases,
    figtracker_importer.figure_revisions,
    figtracker_importer.figure_source_records,
    figtracker_importer.figure_warnings,
    figtracker_importer.figures,
    figtracker_importer.materials,
    figtracker_importer.origins,
    figtracker_importer.product_lines,
    figtracker_importer.release_types,
    figtracker_importer.scales,
    figtracker_importer.sources
restrict;
drop schema figtracker_importer restrict;
alter schema figtracker_next rename to figtracker_importer;
