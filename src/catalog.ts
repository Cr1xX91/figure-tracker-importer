import type { Client } from 'pg';
import { catalogResolver } from './catalog-resolver';
import type { Figure } from './figures';
import { normalize } from './normalize';
import { persistFigures, persistRevision } from './persist-figures';
import { persistRelations } from './persist-relations';

export async function writeCatalog(client: Client, records: { figure: Figure; source: string }[], batchSize: number) {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) throw new Error('IMPORT_BATCH_SIZE inválido');
  await client.query("select pg_advisory_xact_lock(hashtextextended('figtracker_importer.catalog', 0))");
  const resolve = catalogResolver(client);
  const changed = new Set<string>();
  let changedRelations = 0;
  for (let offset = 0; offset < records.length; offset += batchSize) {
    const batch = records.slice(offset, offset + batchSize).map(record => ({
      ...record, data: normalize(record.figure),
    }));
    const rows = [];
    for (const { figure, data } of batch) {
      rows.push({
        id: figure.id, name: figure.name, ...data.measurements,
        scale_id: await resolve('scales', data.scale),
        category_id: await resolve('categories', data.category),
      });
    }
    for (const id of await persistFigures(client, rows)) changed.add(id);

    for (const { figure, source, data } of batch) {
      const result = await persistRevision(client, figure, data.revision, await resolve('sources', source));
      if (result.switched) {
        changed.add(figure.id);
        changedRelations++;
      }
      if (result.newRevision) await persistRelations(client, resolve, figure, data);
    }
  }
  return { changed: changed.size, changedRelations };
}
