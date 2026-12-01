begin;

do $$
begin
    if not exists (select 1 from pg_roles where rolname = 'figtracker_netlify_reader') then
        create role figtracker_netlify_reader nologin noinherit connection limit 10;
    end if;
end;
$$;

alter role figtracker_netlify_reader set default_transaction_read_only = on;
grant usage on schema figtracker_importer to figtracker_netlify_reader;

do $$
declare
    table_name text;
begin
    foreach table_name in array array[
        'figures', 'categories', 'classifications', 'origins', 'scales', 'versions',
        'characters', 'figure_characters', 'companies', 'figure_companies',
        'artists', 'figure_artists', 'materials', 'figure_materials'
    ] loop
        execute format('grant select on figtracker_importer.%I to figtracker_netlify_reader', table_name);
        execute format('create policy netlify_catalog_read on figtracker_importer.%I
            for select to figtracker_netlify_reader using (true)', table_name);
    end loop;
end;
$$;

commit;
