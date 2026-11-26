import { describe, expect, it } from 'vitest';
import { parseFigures } from '../src/figures';

const uuid = 'c1fddfeb-f26c-4634-b8cc-4f1d543276ce';

describe('parseFigures', () => {
  it('normalizes field variants while retaining source data', () => {
    const original = { uuid: uuid.toUpperCase(), Character: ' Ana ', Characters: 'Ana, Bob', Releases: '07/30/2018 as Standard', extra: 1 };
    expect(parseFigures([original])[0]).toMatchObject({
      id: uuid, characters: ['Ana', 'Bob'], release_date: '2018-07-30', source: original,
    });
  });

  it('rejects invalid UUIDs, repeated UUIDs and impossible explicit dates', () => {
    expect(() => parseFigures([{ uuid: 'invalid' }])).toThrow();
    expect(() => parseFigures([{ uuid }, { uuid: uuid.toUpperCase() }])).toThrow(/duplicado/);
    expect(() => parseFigures([{ uuid, release_date: '02/30/2024' }])).toThrow(/release_date/);
  });

  it('keeps composite company and classification labels intact', () => {
    const original = { uuid, Companies: 'A as ManufacturerB as Distributor', Classification: 'A, B as Product lines' };
    expect(parseFigures([original])[0]).toMatchObject({
      companies: ['A as ManufacturerB as Distributor'], classifications: ['A, B as Product lines'],
    });
  });
});
