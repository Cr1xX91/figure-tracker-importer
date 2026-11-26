import type { Client } from 'pg';
import type { Catalog, CatalogResolver } from './catalog-resolver';
import type { NamedRole } from './extract';
import type { Figure } from './figures';
import type { NormalizedFigure } from './normalize';

type Row = Record<string, unknown>;
const relations = {
  figure_materials: ['material_id'],
  figure_characters: ['character_id'],
  figure_origins: ['origin_id'],
  figure_product_lines: ['product_line_id', 'product_number'],
  figure_companies: ['company_id', 'role_id', 'relation_key'],
  figure_artists: ['artist_id', 'role_id', 'relation_key'],
  figure_releases: ['position', 'released_on', 'release_type_id', 'country_id', 'currency_id', 'price', 'details'],
  figure_images: ['url', 'original_url', 'position'],
  figure_warnings: ['message'],
  figure_external_stats: ['metric', 'value'],
  figure_external_references: ['kind', 'value'],
} as const;

export async function persistRelations(client: Client, resolve: CatalogResolver, figure: Figure, data: NormalizedFigure) {
  const { id } = figure;
  const { revision } = data;

  async function associations(values: NamedRole[], table: 'companies' | 'artists') {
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

  const links = async (table: Catalog, values: string[], column: string) => {
    const rows: Row[] = [];
    for (const value of values) {
      const id = await resolve(table, value);
      if (id) rows.push({ [column]: id });
    }
    return rows;
  };
  const characters = await links('characters', data.characters, 'character_id');
  const originId = await resolve('origins', data.origin);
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
  const productLines: Row[] = [];
  for (const line of data.lines) {
    const lineId = await resolve('product_lines', line.label);
    if (lineId) productLines.push({ product_line_id: lineId, product_number: line.productNumber });
  }
  const rows = {
    figure_materials: await links('materials', data.materials, 'material_id'),
    figure_characters: characters,
    figure_origins: originId ? [{ origin_id: originId }] : [],
    figure_product_lines: productLines,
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
