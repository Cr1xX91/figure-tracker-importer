import type { Client } from 'pg';
import type { CatalogResolver } from './catalog-resolver';
import type { Figure } from './figures';

export async function persistFigures(client: Client, resolve: CatalogResolver, figures: Figure[]) {
  const rows = [];
  for (const figure of figures) {
    rows.push({
      id: figure.id,
      category_id: await resolve('categories', figure.category),
      classification_id: await resolve('classifications', figure.classification),
      origin_id: await resolve('origins', figure.origin),
      scale_id: figure.scale ? await resolve('scales', figure.scale) : null,
      version_id: figure.version ? await resolve('versions', figure.version) : null,
      releases: figure.releases, images: figure.images, stats: figure.stats,
    });
  }
  const withoutAmiamiOffers = "regexp_replace(existing.releases, ' · AmiAmi( descuento)?: [0-9,.]+ [A-Z]{3}$', '', 'gn')";
  const keepExistingOffers = `coalesce(${withoutAmiamiOffers} = excluded.releases, false)`;
  const incomingReleases = `case when ${keepExistingOffers} then existing.releases else excluded.releases end`;
  const result = await client.query<{ id: string }>(`
    insert into figtracker_importer.figures as existing
      (id, category_id, classification_id, origin_id, scale_id, version_id, releases, images, stats)
    select id, category_id, classification_id, origin_id, scale_id, version_id, releases, images, stats
    from jsonb_populate_recordset(null::figtracker_importer.figures, $1::jsonb)
    on conflict (id) do update set category_id=excluded.category_id, classification_id=excluded.classification_id,
      origin_id=excluded.origin_id, scale_id=excluded.scale_id, version_id=excluded.version_id, releases=${incomingReleases},
      images=excluded.images, stats=excluded.stats
    where (existing.category_id,existing.classification_id,existing.origin_id,existing.scale_id,existing.version_id,
           existing.releases,existing.images,existing.stats) is distinct from
          (excluded.category_id,excluded.classification_id,excluded.origin_id,excluded.scale_id,excluded.version_id,
           ${incomingReleases},excluded.images,excluded.stats)
    returning id`, [JSON.stringify(rows)]);
  return result.rows.map(row => row.id);
}
