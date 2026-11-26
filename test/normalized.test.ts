import { describe, expect, it } from 'vitest';
import { parseFigures } from '../src/figures';
import { keyFor, normalize } from '../src/normalize';

const uuid = 'c1fddfeb-f26c-4634-b8cc-4f1d543276ce';

describe('normalized mapping', () => {
  it('separates the roles observed in composite company and artist strings', () => {
    const [figure] = parseFigures([{ uuid, Companies: 'A as ManufacturerB as Distributor',
      Artistas: ['Ada, Vera as Sculptors'], Classification: 'Line A, Line B as Product lines',
      dimensiones: { escala: '1 : 7' } }]);
    const data = normalize(figure!);
    expect(data).toMatchObject({
      companies: [{ label: 'A', role: 'manufacturer' }, { label: 'B', role: 'distributor' }],
      artists: [{ label: 'Ada', role: 'sculptor' }, { label: 'Vera', role: 'sculptor' }],
      lines: ['Line A', 'Line B'], scale: '1/7',
    });
    expect(keyFor('  Ａ\u00a0BC ')).toBe('a bc');
  });

  it('extracts release fields without assigning a price or country for unknown text', () => {
    const [figure, unknown] = parseFigures([
      { uuid, Releases: '06/22/2017 as Limited + Exclusive (Japan) «Store»4,500 JPY (USD)  • 4521329163499' },
      { uuid: 'c1fddfeb-f26c-4634-b8cc-4f1d543276cf', Releases: 'unstructured' },
    ]);
    expect(normalize(figure!).releases[0]).toMatchObject({
      released_on: '2017-06-22', type: 'Limited + Exclusive', country: 'Japan', currency: 'JPY', price: '4500',
    });
    expect(normalize(figure!).references).toEqual(['4521329163499']);
    expect(normalize(unknown!).releases[0]).toMatchObject({
      released_on: null, type: null, country: null, currency: null, price: null,
    });
  });

  it('preserves unknown JSON keys without interpreting them as object prototypes', () => {
    const input = JSON.parse(`{"uuid":"${uuid}","__proto__":{"retained":true}}`);
    const [figure] = parseFigures([input]);
    expect(Object.hasOwn(figure!.source, '__proto__')).toBe(true);
    expect(JSON.stringify(figure!.source)).toBe(JSON.stringify(input));
  });

  it('uses the same revision for reordered object keys and retains array order', () => {
    const rev = (value: object) => normalize(parseFigures([value])[0]!).revision;
    expect(rev({ uuid, other: { a: 1, b: 2 } })).toBe(rev({ other: { b: 2, a: 1 }, uuid }));
    expect(rev({ uuid, other: [1, 2] })).not.toBe(rev({ uuid, other: [2, 1] }));
  });
});
