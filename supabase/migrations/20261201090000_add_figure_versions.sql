select pg_advisory_xact_lock(hashtextextended('figtracker_importer.catalog', 0));

create table figtracker_importer.versions (
    id bigint generated always as identity primary key,
    name text not null unique check (btrim(name) <> '')
);

create unique index versions_normalized_name_idx
    on figtracker_importer.versions (lower(name));

alter table figtracker_importer.versions enable row level security;

alter table figtracker_importer.figures
    add column version_id bigint references figtracker_importer.versions(id);

create index figures_version_idx on figtracker_importer.figures (version_id);

-- Older imports stored the edition as a category. Preserve the second run
-- when it is explicitly present in the historical release text.
insert into figtracker_importer.versions (name)
select distinct case
    when f.releases ~* 'Bare Leg Bunny Ver\.[[:space:]]*2nd[[:space:]]*$'
        then 'Bare Leg Bunny Ver. 2nd'
    else 'Bare Leg Bunny Ver.'
end
from figtracker_importer.figures f
join figtracker_importer.categories c on c.id = f.category_id
where lower(c.name) = 'bare leg bunny ver.';

insert into figtracker_importer.categories (name)
select 'Prepainted'
where exists (
    select 1 from figtracker_importer.categories where lower(name) = 'bare leg bunny ver.'
)
on conflict do nothing;

update figtracker_importer.figures f
set category_id = prepainted.id, version_id = version.id
from figtracker_importer.categories old, figtracker_importer.categories prepainted, figtracker_importer.versions version
where f.category_id = old.id
  and lower(old.name) = 'bare leg bunny ver.'
  and lower(prepainted.name) = 'prepainted'
  and version.name = case
    when f.releases ~* 'Bare Leg Bunny Ver\.[[:space:]]*2nd[[:space:]]*$'
        then 'Bare Leg Bunny Ver. 2nd'
    else 'Bare Leg Bunny Ver.'
  end;

delete from figtracker_importer.categories c
where lower(c.name) = 'bare leg bunny ver.'
  and not exists (select 1 from figtracker_importer.figures f where f.category_id = c.id);

do $$
begin
    if exists (select 1 from figtracker_importer.categories where lower(name) = 'bare leg bunny ver.') then
        raise exception 'Legacy Bare Leg category still has references';
    end if;
end $$;
