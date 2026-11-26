import { describe, expect, it } from 'vitest';
import { parseFigures } from '../src/figures';

const base = { uuid: 'c1fddfeb-f26c-4634-b8cc-4f1d543276ce', Category: 'Prepainted', Origin: 'Source' };

describe('catalog normalization', () => {
  it.each([
    ['Bishoujo Statue, Street Fighter x Bishoujo as Product lines', 'Bishoujo Statue'],
    ['Figma (#313) as Product line', 'Figma'], ['Figma (#308) as Product line', 'Figma'],
    ['Nendoroid (#425) as Product line', 'Nendoroid'], ['ARTFX J as Product line', 'ARTFX J'],
  ])('keeps the first classification from %s', (input, expected) => {
    expect(parseFigures([{ ...base, Classifications: input }])[0]?.classification).toBe(expected);
  });

  it('separates concatenated companies and multiple artists with plural roles', () => {
    const [figure] = parseFigures([{ ...base, Classification: 'Figma', Company: 'A as ManufacturerB as Distributor',
      Artistas: ['Ada, Vera as Sculptors', 'Yamashita Shunya as Illustrator'], Materials: 'ABS, PVC, abs' }]);
    expect(figure).toMatchObject({ companies: ['A', 'B'], materials: ['ABS', 'PVC'], artists: [
      { name: 'Ada', role: 'Sculptor' }, { name: 'Vera', role: 'Sculptor' },
      { name: 'Yamashita Shunya', role: 'Illustrator' },
    ] });
  });
});
