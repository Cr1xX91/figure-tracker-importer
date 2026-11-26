create table figtracker_importer.scales (
    id bigint generated always as identity primary key,
    key text not null unique check (key <> ''),
    label text not null check (label <> '')
);

create table figtracker_importer.categories (
    id bigint generated always as identity primary key,
    key text not null unique check (key <> ''),
    label text not null check (label <> '')
);

create table figtracker_importer.companies (
    id bigint generated always as identity primary key,
    key text not null unique check (key <> ''),
    label text not null check (label <> '')
);

create table figtracker_importer.company_roles (
    id bigint generated always as identity primary key,
    key text not null unique check (key <> ''),
    label text not null check (label <> '')
);

create table figtracker_importer.product_lines (
    id bigint generated always as identity primary key,
    key text not null unique check (key <> ''),
    label text not null check (label <> '')
);

create table figtracker_importer.materials (
    id bigint generated always as identity primary key,
    key text not null unique check (key <> ''),
    label text not null check (label <> '')
);

create table figtracker_importer.origins (
    id bigint generated always as identity primary key,
    key text not null unique check (key <> ''),
    label text not null check (label <> '')
);

create table figtracker_importer.characters (
    id bigint generated always as identity primary key,
    key text not null unique check (key <> ''),
    label text not null check (label <> '')
);

create table figtracker_importer.artists (
    id bigint generated always as identity primary key,
    key text not null unique check (key <> ''),
    label text not null check (label <> '')
);

create table figtracker_importer.artist_roles (
    id bigint generated always as identity primary key,
    key text not null unique check (key <> ''),
    label text not null check (label <> '')
);

create table figtracker_importer.release_types (
    id bigint generated always as identity primary key,
    key text not null unique check (key <> ''),
    label text not null check (label <> '')
);

create table figtracker_importer.currencies (
    id bigint generated always as identity primary key,
    key text not null unique check (key <> ''),
    label text not null check (label <> '')
);

create table figtracker_importer.countries (
    id bigint generated always as identity primary key,
    key text not null unique check (key <> ''),
    label text not null check (label <> '')
);

create table figtracker_importer.sources (
    id bigint generated always as identity primary key,
    key text not null unique check (key <> ''),
    label text not null check (label <> '')
);

alter table figtracker_importer.figures
    add column scale_id bigint references figtracker_importer.scales,
    add column category_id bigint references figtracker_importer.categories,
    add column current_revision text;
create index figures_scale_idx on figtracker_importer.figures (scale_id);
create index figures_normalized_category_idx on figtracker_importer.figures (category_id);

create table figtracker_importer.figure_revisions (
    figure_id uuid not null references figtracker_importer.figures,
    revision text not null,
    payload jsonb not null,
    primary key (figure_id, revision)
);

alter table figtracker_importer.figures add foreign key (id, current_revision)
    references figtracker_importer.figure_revisions (figure_id, revision);

create table figtracker_importer.figure_source_records (
    figure_id uuid not null,
    revision text not null,
    source_id bigint not null references figtracker_importer.sources,
    primary key (figure_id, revision, source_id),
    foreign key (figure_id, revision) references figtracker_importer.figure_revisions
);
create index figure_source_records_source_idx on figtracker_importer.figure_source_records (source_id);

create table figtracker_importer.figure_materials (
    figure_id uuid not null,
    revision text not null,
    material_id bigint not null references figtracker_importer.materials,
    primary key (figure_id, revision, material_id),
    foreign key (figure_id, revision) references figtracker_importer.figure_revisions
);

create index figure_materials_material_id_idx on figtracker_importer.figure_materials (material_id);

create table figtracker_importer.figure_characters (
    figure_id uuid not null,
    revision text not null,
    character_id bigint not null references figtracker_importer.characters,
    primary key (figure_id, revision, character_id),
    foreign key (figure_id, revision) references figtracker_importer.figure_revisions
);

create index figure_characters_character_id_idx on figtracker_importer.figure_characters (character_id);

create table figtracker_importer.figure_origins (
    figure_id uuid not null,
    revision text not null,
    origin_id bigint not null references figtracker_importer.origins,
    primary key (figure_id, revision, origin_id),
    foreign key (figure_id, revision) references figtracker_importer.figure_revisions
);

create index figure_origins_origin_id_idx on figtracker_importer.figure_origins (origin_id);

create table figtracker_importer.figure_product_lines (
    figure_id uuid not null,
    revision text not null,
    product_line_id bigint not null references figtracker_importer.product_lines,
    primary key (figure_id, revision, product_line_id),
    foreign key (figure_id, revision) references figtracker_importer.figure_revisions
);

create index figure_product_lines_product_line_id_idx on figtracker_importer.figure_product_lines (product_line_id);

create table figtracker_importer.figure_companies (
    figure_id uuid not null,
    revision text not null,
    company_id bigint not null references figtracker_importer.companies,
    role_id bigint references figtracker_importer.company_roles,
    relation_key text not null,
    primary key (figure_id, revision, relation_key),
    foreign key (figure_id, revision) references figtracker_importer.figure_revisions
);

create index figure_companies_company_id_idx on figtracker_importer.figure_companies (company_id);

create index figure_companies_role_id_idx on figtracker_importer.figure_companies (role_id);

create table figtracker_importer.figure_artists (
    figure_id uuid not null,
    revision text not null,
    artist_id bigint not null references figtracker_importer.artists,
    role_id bigint references figtracker_importer.artist_roles,
    relation_key text not null,
    primary key (figure_id, revision, relation_key),
    foreign key (figure_id, revision) references figtracker_importer.figure_revisions
);

create index figure_artists_artist_id_idx on figtracker_importer.figure_artists (artist_id);

create index figure_artists_role_id_idx on figtracker_importer.figure_artists (role_id);

create table figtracker_importer.figure_releases (
    figure_id uuid not null,
    revision text not null,
    position integer not null check (position > 0),
    released_on date,
    release_type_id bigint references figtracker_importer.release_types,
    country_id bigint references figtracker_importer.countries,
    currency_id bigint references figtracker_importer.currencies,
    price numeric check (price >= 0),
    details text not null,
    primary key (figure_id, revision, position),
    foreign key (figure_id, revision) references figtracker_importer.figure_revisions
);

create index figure_releases_release_type_id_idx on figtracker_importer.figure_releases (release_type_id);

create index figure_releases_country_id_idx on figtracker_importer.figure_releases (country_id);

create index figure_releases_currency_id_idx on figtracker_importer.figure_releases (currency_id);

create table figtracker_importer.figure_images (
    figure_id uuid not null,
    revision text not null,
    url text not null,
    original_url text,
    position integer not null check (position > 0),
    primary key (figure_id, revision, url),
    foreign key (figure_id, revision) references figtracker_importer.figure_revisions
);

create table figtracker_importer.figure_warnings (
    figure_id uuid not null,
    revision text not null,
    message text not null,
    primary key (figure_id, revision, message),
    foreign key (figure_id, revision) references figtracker_importer.figure_revisions
);

create table figtracker_importer.figure_external_stats (
    figure_id uuid not null,
    revision text not null,
    metric text not null,
    value jsonb not null,
    primary key (figure_id, revision, metric),
    foreign key (figure_id, revision) references figtracker_importer.figure_revisions
);

create table figtracker_importer.figure_external_references (
    figure_id uuid not null,
    revision text not null,
    kind text not null,
    value text not null,
    primary key (figure_id, revision, kind, value),
    foreign key (figure_id, revision) references figtracker_importer.figure_revisions
);

create table figtracker_importer.character_origins (
    character_id bigint not null references figtracker_importer.characters,
    origin_id bigint not null references figtracker_importer.origins,
    primary key (character_id, origin_id)
);
create index character_origins_origin_idx on figtracker_importer.character_origins (origin_id);

alter table figtracker_importer.figures enable row level security;

alter table figtracker_importer.scales enable row level security;

alter table figtracker_importer.categories enable row level security;

alter table figtracker_importer.companies enable row level security;

alter table figtracker_importer.company_roles enable row level security;

alter table figtracker_importer.product_lines enable row level security;

alter table figtracker_importer.materials enable row level security;

alter table figtracker_importer.origins enable row level security;

alter table figtracker_importer.characters enable row level security;

alter table figtracker_importer.artists enable row level security;

alter table figtracker_importer.artist_roles enable row level security;

alter table figtracker_importer.release_types enable row level security;

alter table figtracker_importer.currencies enable row level security;

alter table figtracker_importer.countries enable row level security;

alter table figtracker_importer.sources enable row level security;

alter table figtracker_importer.figure_revisions enable row level security;

alter table figtracker_importer.figure_source_records enable row level security;

alter table figtracker_importer.figure_materials enable row level security;

alter table figtracker_importer.figure_characters enable row level security;

alter table figtracker_importer.figure_origins enable row level security;

alter table figtracker_importer.figure_product_lines enable row level security;

alter table figtracker_importer.figure_companies enable row level security;

alter table figtracker_importer.figure_artists enable row level security;

alter table figtracker_importer.figure_releases enable row level security;

alter table figtracker_importer.figure_images enable row level security;

alter table figtracker_importer.figure_warnings enable row level security;

alter table figtracker_importer.figure_external_stats enable row level security;

alter table figtracker_importer.figure_external_references enable row level security;

alter table figtracker_importer.character_origins enable row level security;
