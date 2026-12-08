import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import type { Client } from 'pg';
import { prepareReleasePriceRepair, repairReleasePrices } from '../src/repair-release-prices';

it('updates only exact matching snapshots and is idempotent against persisted data', async () => {
  const db = new PGlite();
  const ids = [
    'ea4c9967-24a1-48f1-9dde-aceb8ffb9f62', 'fa4c9967-24a1-48f1-9dde-aceb8ffb9f62', 'ca4c9967-24a1-48f1-9dde-aceb8ffb9f62',
  ];
  const expected = '2027-04 · 4595316221523';
  const offer = { sku: 'FIGURE-211435', jan: '4595316221523', month: '2027-04', amount: 27170, currency: 'JPY', kind: 'discount' };
  const plan = ids.map(id => ({ id, expected, offer }));
  try {
    await db.exec('create schema figtracker_importer; create table figtracker_importer.figures (id uuid primary key, releases text)');
    await db.query('insert into figtracker_importer.figures values ($1,$2),($3,$4)', [ids[0], expected, ids[1], expected + ' · 28,600 JPY']);
    const client = db as unknown as Pick<Client, 'query'>;
    expect(prepareReleasePriceRepair(plan)).toHaveLength(3);
    expect(await repairReleasePrices(client, plan)).toEqual([ids[0]]);
    expect(await repairReleasePrices(client, plan)).toEqual([]);
    const { rows } = await db.query<{ releases: string }>('select releases from figtracker_importer.figures order by id');
    expect(rows.map(row => row.releases)).toEqual([expected + ' · AmiAmi descuento: 27,170 JPY', expected + ' · 28,600 JPY']);
  } finally {
    await db.close();
  }
});

it('persists prices through the normal importer and preserves a verified offer on legacy replay', async () => {
  const db = new PGlite();
  const { parseFigures } = await import('../src/figures');
  const { persistFigures } = await import('../src/persist-figures');
  try {
    await db.exec(`create schema figtracker_importer;
      create table figtracker_importer.figures (
        id uuid primary key, import_source_url text unique, category_id bigint, classification_id bigint, origin_id bigint,
        scale_id bigint, version_id bigint, releases text, images text[] not null, stats jsonb not null
      )`);
    const item = {
      uuid: 'ea4c9967-24a1-48f1-9dde-aceb8ffb9f62', Category: 'Prepainted',
      Origin: 'Example', Classification: 'Scale Figure',
      ProductCode: 'FIGURE-211435', JAN: '4595316221523', Releases: '2027-04 · 4595316221523',
    };
    const offer = { sku: item.ProductCode, jan: item.JAN, month: '2027-04', amount: 27170, currency: 'JPY', kind: 'discount' };
    const client = db as unknown as Client;
    const resolve = async () => 1;
    await persistFigures(client, resolve, parseFigures([{ ...item, AmiAmiOffer: offer }]));
    expect(await persistFigures(client, resolve, parseFigures([item]))).toEqual([]);
    const { rows } = await db.query<{ releases: string }>('select releases from figtracker_importer.figures');
    expect(rows[0]?.releases).toContain('AmiAmi descuento: 27,170 JPY');
  } finally {
    await db.close();
  }
});
