import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { writeCatalog } from '../src/catalog';
import { connect, databaseUrl, ensureDevelopment } from '../src/database';
import { parseFigures } from '../src/figures';
import type { FigureResponse } from '../src/normalize';

it.runIf(process.env.RUN_PG_INTEGRATION === '1')('reuses characters, returns arrays and keeps catalog links and history on partial reimports', async () => {
  const url = databaseUrl();
  await ensureDevelopment(url);
  const client = connect(url);
  const tag = randomUUID();
  const fixture = { uuid: randomUUID(), Character: 'Elsa', Characters: ['Olaf, Elsa'],
    Classification: 'Figma (#308) as Product line', Category: 'Test ' + tag, Origin: 'Test Origin ' + tag,
    Artistas: ['Test artist as Sculptor'], Company: 'Test company as Manufacturer', Materials: 'ABS',
    Version: 'First', dimensiones: { escala: '1/7' },
    Releases: '2027-01 · 1234567890123 · 14,800 JPY\n2028-03 · 1234567890123 · 16,000 JPY',
    imagenes: ['https://cdn.botwey.com/figuras/old.jpg'], stats: { 'Owned by': 24 } };
  const empty = { ...fixture, uuid: randomUUID(), Character: undefined, Characters: [] };
  const second = { ...fixture, uuid: randomUUID(), Characters: ['Elsa'] };
  const input = [fixture, empty, second];
  try {
    await client.connect();
    await client.query('BEGIN');
    expect(await writeCatalog(client, parseFigures(input), 2)).toEqual({ changed: 3, changedRelations: 3 });
    expect(await writeCatalog(client, parseFigures(input), 1)).toEqual({ changed: 0, changedRelations: 0 });

    const query = readFileSync('queries/figures.sql', 'utf8').trim().replace(/;$/u, '');
    const result = await client.query<{ figure: FigureResponse }>(
      `select row_to_json(q) figure from (${query}) q where q.id=any($1::uuid[])`, [input.map(record => record.uuid)],
    );
    const find = (id: string) => result.rows.find(row => row.figure.id === id)!.figure;
    expect(find(empty.uuid).characterIds).toEqual([]);
    expect(find(second.uuid).characterIds).toHaveLength(1);
    expect(find(fixture.uuid).characterIds).toHaveLength(2);
    expect(find(fixture.uuid).characterIds).toContain(find(second.uuid).characterIds[0]);
    expect(find(fixture.uuid)).not.toHaveProperty('characterId');

    expect(await writeCatalog(client, parseFigures([{ ...fixture, Characters: [], Version: null,
      dimensiones: null, Releases: null, imagenes: [], stats: null }]), 1))
      .toEqual({ changed: 0, changedRelations: 0 });
    const [saved] = (await client.query(
      'select releases, images, stats, version_id, scale_id from figtracker_importer.figures where id=$1', [fixture.uuid],
    )).rows;
    expect(saved).toMatchObject({
      releases: fixture.Releases, images: fixture.imagenes, stats: { ownedBy: 24 },
      version_id: expect.any(String), scale_id: expect.any(String),
    });
    expect((await client.query(
      'select character_id from figtracker_importer.figure_characters where figure_id=$1', [fixture.uuid],
    )).rows).toHaveLength(2);
    await client.query('ROLLBACK');
  } finally {
    await client.end().catch(() => {});
  }
}, 30_000);
