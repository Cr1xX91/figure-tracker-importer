import type { Client } from 'pg';
import { catalogResolver } from './catalog-resolver';
import type { Figure } from './figures';
import { persistFigures } from './persist-figures';
import { persistRelations } from './persist-relations';

export async function writeCatalog(client: Client, records: Figure[], batchSize: number) {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) throw new Error('Invalid IMPORT_BATCH_SIZE');
  await client.query("select pg_advisory_xact_lock(hashtextextended('figtracker_importer.catalog', 0))");
  const resolve = catalogResolver(client);
  const changed = new Set<string>();
  let changedRelations = 0;
  for (let offset = 0; offset < records.length; offset += batchSize) {
    const batch = records.slice(offset, offset + batchSize);
    for (const id of await persistFigures(client, resolve, batch)) changed.add(id);
    for (const figure of batch) {
      if (await persistRelations(client, resolve, figure)) {
        changed.add(figure.id);
        changedRelations++;
      }
    }
  }
  return { changed: changed.size, changedRelations };
}
