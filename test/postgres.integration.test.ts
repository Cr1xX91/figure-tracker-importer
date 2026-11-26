import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { writeCatalog } from '../src/catalog';
import { connect, databaseUrl, ensureDevelopment } from '../src/database';
import { parseFigures } from '../src/figures';

it.runIf(process.env.RUN_PG_INTEGRATION === '1')('writes, replays and revises a figure without losing history', async () => {
  const url = databaseUrl();
  await ensureDevelopment(url);
  const client = connect(url);
  const uuid = randomUUID();
  const source = 'test-' + uuid + '.json';
  const original = { uuid, Category: 'Test ' + uuid, Materials: 'ABS, PVC', Company: 'A as Manufacturer',
    Classifications: 'Figma (#A-313), Figma (#A-313), Nendoroid (#425), ARTFX J, ARTFX J as Product lines',
    Character: 'Sample', Origin: 'Sample Origin', imagenes: [{ url: 'https://example.com/figure.png' }] };
  const records = (obj: typeof original) => [{ figure: parseFigures([obj])[0]!, source }];
  try {
    await client.connect();
    await client.query('BEGIN');
    expect(await writeCatalog(client, records(original), 1)).toEqual({ changed: 1, changedRelations: 1 });
    expect(await writeCatalog(client, records(original), 2)).toEqual({ changed: 0, changedRelations: 0 });
    const first = await client.query(
      `select r.payload, (select count(*)::int from figtracker_importer.figure_materials m
        where (m.figure_id,m.revision)=(f.id,f.current_revision)) as materials
       from figtracker_importer.figures f join figtracker_importer.figure_revisions r
       on (r.figure_id,r.revision)=(f.id,f.current_revision) where f.id=$1`, [uuid]);
    expect(first.rows).toEqual([{ payload: original, materials: 2 }]);
    const lines = await client.query(
      `select p.label, l.product_number from figtracker_importer.figure_product_lines l
       join figtracker_importer.product_lines p on p.id=l.product_line_id
       where l.figure_id=$1 order by p.label`, [uuid]);
    expect(lines.rows).toEqual([
      { label: 'ARTFX J', product_number: null }, { label: 'Figma', product_number: 'A-313' },
      { label: 'Nendoroid', product_number: '425' },
    ]);
    expect(await writeCatalog(client, records({ ...original, Materials: 'ABS' }), 1))
      .toEqual({ changed: 1, changedRelations: 1 });
    const revisions = await client.query(
      `select count(*)::int as count from figtracker_importer.figure_revisions where figure_id=$1`, [uuid]);
    expect(revisions.rows[0].count).toBe(2);
    await client.query('SAVEPOINT invalid_reference');
    await expect(client.query(
      `insert into figtracker_importer.figure_origins select id,current_revision,-1
       from figtracker_importer.figures where id=$1`, [uuid])).rejects.toMatchObject({ code: '23503' });
    await client.query('ROLLBACK TO SAVEPOINT invalid_reference');
    await client.query('ROLLBACK');
    expect((await client.query('select 1 from figtracker_importer.figures where id=$1', [uuid])).rowCount).toBe(0);
  } finally {
    await client.end().catch(() => {});
  }
}, 30_000);
