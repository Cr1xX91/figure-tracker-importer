import type { Client } from 'pg';
import type { Figure } from './figures';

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
