import type { Client } from 'pg';
import type { CatalogResolver } from './catalog-resolver';
import type { Figure } from './figures';
import { mergeReleases } from './releases';

export async function persistFigures(client: Client, resolve: CatalogResolver, figures: Figure[]) {
  const previous = await client.query<{ id: string; releases: string | null }>(
    'select id, releases from figtracker_importer.figures where id=any($1::uuid[]) order by id for update',
    [figures.map(figure => figure.id)],
  );
  const releasesById = new Map(previous.rows.map(figure => [figure.id, figure.releases]));
  const rows = [];
  for (const figure of figures) {
    rows.push({
      id: figure.id,
      import_source_url: figure.sourceUrl,
      category_id: await resolve('categories', figure.category),
      classification_id: await resolve('classifications', figure.classification),
      origin_id: await resolve('origins', figure.origin),
      scale_id: figure.scale ? await resolve('scales', figure.scale) : null,
      version_id: figure.version ? await resolve('versions', figure.version) : null,
      releases: mergeReleases(releasesById.get(figure.id) ?? null, figure.releases), images: figure.images, stats: figure.stats,
    });
  }
  const sourceUrl = 'coalesce(existing.import_source_url, excluded.import_source_url)';
  const scale = 'coalesce(excluded.scale_id, existing.scale_id)';
  const version = 'coalesce(excluded.version_id, existing.version_id)';
  const images = `array(
    select value from unnest(excluded.images || existing.images) with ordinality as urls(value, position)
    group by value order by min(position)
  )`;
  const stats = 'existing.stats || excluded.stats';
  const result = await client.query<{ id: string }>(`
    insert into figtracker_importer.figures as existing
      (id, import_source_url, category_id, classification_id, origin_id, scale_id, version_id, releases, images, stats)
    select id, import_source_url, category_id, classification_id, origin_id, scale_id, version_id, releases, images, stats
    from jsonb_populate_recordset(null::figtracker_importer.figures, $1::jsonb)
    on conflict (id) do update set import_source_url=${sourceUrl}, category_id=excluded.category_id, classification_id=excluded.classification_id,
      origin_id=excluded.origin_id, scale_id=${scale}, version_id=${version}, releases=excluded.releases,
      images=${images}, stats=${stats}
    where (existing.import_source_url,existing.category_id,existing.classification_id,existing.origin_id,existing.scale_id,existing.version_id,
           existing.releases,existing.images,existing.stats) is distinct from
          (${sourceUrl},excluded.category_id,excluded.classification_id,excluded.origin_id,${scale},${version},
           excluded.releases,${images},${stats})
    returning id`, [JSON.stringify(rows)]);
  return result.rows.map(row => row.id);
}
