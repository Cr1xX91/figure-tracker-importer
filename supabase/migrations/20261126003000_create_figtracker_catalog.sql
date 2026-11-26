create schema figtracker_importer;

create table figtracker_importer.figures (
    id uuid primary key,
    name text,
    category text,
    characters text[] not null,
    classifications text[] not null,
    companies text[] not null,
    materials text[] not null,
    origin text,
    release_details text,
    release_date date,
    notes text,
    artists text[] not null,
    dimensions jsonb not null,
    images jsonb not null,
    stats jsonb not null,
    source jsonb not null
);

alter table figtracker_importer.figures enable row level security;
