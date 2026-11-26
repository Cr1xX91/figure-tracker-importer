import type { Client } from 'pg';
import type { Figure } from './figures';
import { keyFor, normalize, type Relation } from './normalize';

const upsert = `
  INSERT INTO figtracker_importer.figures AS current (
    id, name, category, characters, classifications, companies, materials,
    origin, release_details, release_date, notes, artists, dimensions, images, stats, source
  )
  SELECT id, name, category, characters, classifications, companies, materials,
    origin, release_details, release_date, notes, artists, dimensions, images, stats, source
  FROM jsonb_populate_recordset(NULL::figtracker_importer.figures, $1::jsonb)
  ORDER BY id
  ON CONFLICT (id) DO UPDATE SET
    name = excluded.name, category = excluded.category, characters = excluded.characters,
    classifications = excluded.classifications, companies = excluded.companies,
    materials = excluded.materials, origin = excluded.origin, release_details = excluded.release_details,
    release_date = excluded.release_date, notes = excluded.notes, artists = excluded.artists,
    dimensions = excluded.dimensions, images = excluded.images, stats = excluded.stats,
    source = excluded.source
  WHERE current.source IS DISTINCT FROM excluded.source
     OR (current.name, current.category, current.characters, current.classifications, current.companies,
         current.materials, current.origin, current.release_details, current.release_date, current.notes,
         current.artists, current.dimensions, current.images, current.stats)
     IS DISTINCT FROM
        (excluded.name, excluded.category, excluded.characters, excluded.classifications, excluded.companies,
         excluded.materials, excluded.origin, excluded.release_details, excluded.release_date, excluded.notes,
         excluded.artists, excluded.dimensions, excluded.images, excluded.stats)
`;

export async function upsertFigures(client: Client, figures: Figure[], batchSize: number) {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) throw new Error('IMPORT_BATCH_SIZE inválido');
  // All sessions acquire row locks in UUID order, even when batch sizes differ.
  const sorted = figures.toSorted((a, b) => a.id.localeCompare(b.id, "en"));
  let changed = 0;
  for (let offset = 0; offset < sorted.length; offset += batchSize) {
    const batch = sorted.slice(offset, offset + batchSize);
    const result = await client.query(upsert, [JSON.stringify(batch)]);
    changed += result.rowCount ?? 0;
  }
  return changed;
}

type Catalog = 'scales' | 'categories' | 'companies' | 'company_roles' | 'product_lines'
  | 'materials' | 'origins' | 'characters' | 'artists' | 'artist_roles' | 'release_types'
  | 'currencies' | 'countries' | 'sources';

type Row = Record<string, unknown>;
const relations = {
  figure_materials: ['material_id'],
  figure_characters: ['character_id'],
  figure_origins: ['origin_id'],
  figure_product_lines: ['product_line_id'],
  figure_companies: ['company_id', 'role_id', 'relation_key'],
  figure_artists: ['artist_id', 'role_id', 'relation_key'],
  figure_releases: ['position', 'released_on', 'release_type_id', 'country_id', 'currency_id', 'price', 'details'],
  figure_images: ['url', 'original_url', 'position'],
  figure_warnings: ['message'],
  figure_external_stats: ['metric', 'value'],
  figure_external_references: ['kind', 'value'],
} as const;

export async function writeCatalog(client: Client, records: { figure: Figure; source: string }[], batchSize: number) {
  // Serialize writers of the catalog, including overlapping imports with distinct input files.
  await client.query("select pg_advisory_xact_lock(hashtextextended('figtracker_importer.catalog', 0))");
  const ids = new Map<string, string>();
  async function resolve(table: Catalog, label: string | null) {
    if (!label) return null;
    const key = table === 'sources' ? label : keyFor(label);
    if (!key) return null;
    const cacheKey = table + ':' + key;
    const cached = ids.get(cacheKey);
    if (cached) return cached;
    const inserted = await client.query<{ id: string }>(
      `insert into figtracker_importer.${table} (key, label) values ($1, $2) on conflict (key) do nothing returning id`,
      [key, label],
    );
    const id = inserted.rows[0]?.id ?? (await client.query<{ id: string }>(
      `select id from figtracker_importer.${table} where key = $1`, [key],
    )).rows[0]!.id;
    ids.set(cacheKey, id);
    return id;
  }

  async function associations(values: Relation[], table: 'companies' | 'artists') {
    const prefix = table === 'companies' ? 'company' : 'artist';
    const rows: Row[] = [];
    for (const { label, role } of values) {
      const id = await resolve(table, label);
      if (id) {
        const roleId = await resolve(table === 'companies' ? 'company_roles' : 'artist_roles', role);
        rows.push({ [prefix + '_id']: id, role_id: roleId, relation_key: `${id}:${roleId ?? ''}` });
      }
    }
    return rows;
  }

  const changed = await upsertFigures(client, records.map(row => row.figure), batchSize);
  let changedRelations = 0;
  for (const { figure, source } of records) {
    const data = normalize(figure);
    const { revision } = data;
    const id = figure.id;
    const written = await client.query(
      'insert into figtracker_importer.figure_revisions (figure_id, revision, payload) values ($1,$2,$3::jsonb) on conflict do nothing',
      [id, revision, JSON.stringify(figure.source)],
    );
    const sourceId = await resolve('sources', source);
    await client.query(
      'insert into figtracker_importer.figure_source_records values ($1,$2,$3) on conflict do nothing',
      [id, revision, sourceId],
    );
    const current = await client.query(
      `update figtracker_importer.figures set scale_id=$3, category_id=$4, current_revision=$2
       where id=$1 and current_revision is distinct from $2`,
      [id, revision, await resolve('scales', data.scale), await resolve('categories', figure.category)],
    );
    changedRelations += current.rowCount ?? 0;
    if (!written.rowCount) continue;

    const links = async (table: Catalog, values: string[], column: string) => {
      const rows: Row[] = [];
      for (const value of values) {
        const id = await resolve(table, value);
        if (id) rows.push({ [column]: id });
      }
      return rows;
    };
    const characters = await links('characters', figure.characters, 'character_id');
    const originId = await resolve('origins', figure.origin);
    if (originId) {
      for (const character of characters) {
        await client.query('insert into figtracker_importer.character_origins values ($1,$2) on conflict do nothing',
          [character.character_id, originId]);
      }
    }
    const releases: Row[] = [];
    for (const { type, country, currency, ...release } of data.releases) {
      releases.push({ ...release, release_type_id: await resolve('release_types', type),
        country_id: await resolve('countries', country), currency_id: await resolve('currencies', currency) });
    }
    const rows = {
      figure_materials: await links('materials', figure.materials, 'material_id'),
      figure_characters: characters,
      figure_origins: originId ? [{ origin_id: originId }] : [],
      figure_product_lines: await links('product_lines', data.lines, 'product_line_id'),
      figure_companies: await associations(data.companies, 'companies'),
      figure_artists: await associations(data.artists, 'artists'),
      figure_releases: releases,
      figure_images: figure.images.map((image, index) => ({ url: image.url, original_url: image.original, position: index + 1 })),
      figure_warnings: figure.notes && /^warning\s*:/iu.test(figure.notes) ? [{ message: figure.notes }] : [],
      figure_external_stats: Object.entries(figure.stats).filter(([, value]) => value !== null).map(([metric, value]) => ({ metric, value })),
      figure_external_references: data.references.map(value => ({ kind: 'release_barcode', value })),
    } satisfies Record<keyof typeof relations, Row[]>;
    for (const table of Object.keys(relations) as (keyof typeof relations)[]) {
      if (!rows[table].length) continue;
      const columns = relations[table].join(', ');
      await client.query(
        `insert into figtracker_importer.${table} (figure_id, revision, ${columns})
         select $1, $2, ${columns} from jsonb_populate_recordset(null::figtracker_importer.${table}, $3::jsonb)
         on conflict do nothing`, [id, revision, JSON.stringify(rows[table])],
      );
    }
  }
  return { changed, changedRelations };
}
