select pg_advisory_xact_lock(hashtextextended('figtracker_importer.catalog', 0));

alter table figtracker_importer.figure_product_lines
    add column id bigint generated always as identity,
    add column product_number text
        check (product_number is null or product_number ~ '^[A-Z0-9][A-Z0-9._/-]*$'),
    drop constraint figure_product_lines_pkey,
    add primary key (id),
    add unique nulls not distinct (figure_id, revision, product_line_id, product_number);

create temporary table product_line_remap on commit drop as
select p.id as old_id, trim(parts[1]) as label,
       lower(trim(parts[1])) as key, upper(parts[2]) as product_number
from figtracker_importer.product_lines p
cross join lateral regexp_matches(p.label, '^(.+?)\s*\(#\s*([A-Za-z0-9][A-Za-z0-9._/-]*)\s*\)\s*$') parts;

insert into figtracker_importer.product_lines (key, label)
select distinct on (key) key, label from product_line_remap order by key, old_id
on conflict (key) do nothing;

insert into figtracker_importer.figure_product_lines (figure_id, revision, product_line_id, product_number)
select link.figure_id, link.revision, canonical.id, coalesce(link.product_number, remap.product_number)
from figtracker_importer.figure_product_lines link
join product_line_remap remap on remap.old_id = link.product_line_id
join figtracker_importer.product_lines canonical on canonical.key = remap.key
on conflict (figure_id, revision, product_line_id, product_number) do nothing;

do $$
begin
    if exists (
        select 1 from figtracker_importer.figure_product_lines link
        join product_line_remap remap on remap.old_id = link.product_line_id
        where not exists (
            select 1 from figtracker_importer.figure_product_lines replacement
            join figtracker_importer.product_lines canonical on canonical.id = replacement.product_line_id
            where (replacement.figure_id, replacement.revision) = (link.figure_id, link.revision)
              and canonical.key = remap.key
              and replacement.product_number = coalesce(link.product_number, remap.product_number)
        )
    ) then
        raise exception 'Product line migration: a numbered relation has no replacement';
    end if;
end $$;

-- Refuse to remove legacy catalogue rows if an unhandled table references them.
do $$
begin
    if exists (
        select 1 from pg_constraint
        where contype = 'f' and confrelid = 'figtracker_importer.product_lines'::regclass
          and (conrelid <> 'figtracker_importer.figure_product_lines'::regclass
               or conname <> 'figure_product_lines_product_line_id_fkey')
    ) then
        raise exception 'Product line migration: unhandled foreign key dependency';
    end if;
end $$;

delete from figtracker_importer.figure_product_lines link
using product_line_remap remap where link.product_line_id = remap.old_id;

delete from figtracker_importer.product_lines line
using product_line_remap remap where line.id = remap.old_id
and not exists (select 1 from figtracker_importer.figure_product_lines where product_line_id = line.id);

-- Preserve the original even for rows written before revision support.
insert into figtracker_importer.figure_revisions (figure_id, revision, payload)
select id, 'legacy:' || encode(sha256(convert_to(source::text, 'UTF8')), 'hex'), source
from figtracker_importer.figures f
where not exists (
    select 1 from figtracker_importer.figure_revisions r where r.figure_id = f.id and r.payload = f.source
)
on conflict do nothing;

update figtracker_importer.figures f set current_revision = (
    select min(r.revision) from figtracker_importer.figure_revisions r
    where r.figure_id = f.id and r.payload = f.source
)
where f.current_revision is null;

do $$
begin
    if exists (
        select 1 from figtracker_importer.figures f
        where not exists (
            select 1 from figtracker_importer.figure_revisions r where r.figure_id = f.id and r.payload = f.source
        )
    ) then
        raise exception 'Figure migration: original payload not preserved';
    end if;
end $$;

alter table figtracker_importer.figures
    add column height_mm numeric,
    add column height_in numeric,
    add column full_size_height_m numeric;

update figtracker_importer.figures
set height_mm = case when jsonb_typeof(dimensions->'altura_mm') = 'number' then (dimensions->>'altura_mm')::numeric end,
    height_in = case when jsonb_typeof(dimensions->'altura_in') = 'number' then (dimensions->>'altura_in')::numeric end,
    full_size_height_m = case when jsonb_typeof(dimensions->'altura_real_m') = 'number' then (dimensions->>'altura_real_m')::numeric end;

alter table figtracker_importer.figures
    drop column category,
    drop column characters,
    drop column classifications,
    drop column companies,
    drop column materials,
    drop column origin,
    drop column release_details,
    drop column release_date,
    drop column notes,
    drop column artists,
    drop column dimensions,
    drop column images,
    drop column stats,
    drop column source;

alter table figtracker_importer.product_lines
    add constraint product_lines_label_without_number
    check (label !~ '\(#\s*[A-Za-z0-9][A-Za-z0-9._/-]*\s*\)\s*$');
