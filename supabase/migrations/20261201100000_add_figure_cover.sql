begin;

select pg_advisory_xact_lock(hashtextextended('figtracker_importer.catalog', 0));

alter table figtracker_importer.figures add column cover_image text;
update figtracker_importer.figures set cover_image = images[1];

create function figtracker_importer.default_figure_cover()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if new.cover_image is null or not coalesce(new.cover_image = any(new.images), false) then
        new.cover_image := new.images[1];
    end if;
    return new;
end;
$$;

create trigger default_figure_cover
before insert or update of images on figtracker_importer.figures
for each row execute function figtracker_importer.default_figure_cover();

alter table figtracker_importer.figures
    add constraint figures_cover_in_gallery check (
        (cardinality(images) = 0 and cover_image is null)
        or (cover_image is not null and coalesce(cover_image = any(images), false))
    );

commit;
