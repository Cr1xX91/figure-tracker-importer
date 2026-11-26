import { describe, expect, it } from 'vitest';
import { parseFigures } from '../src/figures';

const base = { uuid: 'c1fddfeb-f26c-4634-b8cc-4f1d543276ce', Category: 'Prepainted',
  Classification: 'Figma (#313) as Product line', Origin: 'Source' };

describe('source adapter', () => {
  it('merges both character variants and splits arrays and comma-separated values', () => {
    const [figure] = parseFigures([{ ...base, Character: ' Elsa, Olaf ', Characters: ['Olaf', 'Red,  Emolga'] }]);
    expect(figure?.characters).toEqual(['Elsa', 'Olaf', 'Red', 'Emolga']);
    expect(parseFigures([{ ...base, Character: 'Elsa' }])[0]?.characters).toEqual(['Elsa']);
    expect(parseFigures([base])[0]?.characters).toEqual([]);
  });

  it('rejects invalid UUIDs and invalid character input', () => {
    expect(() => parseFigures([{ ...base, uuid: 'invalid' }])).toThrow();
    expect(() => parseFigures([{ ...base, Characters: ['Elsa', 1] }])).toThrow();
  });

  it('preserves releases and image order, retaining only CDN URLs and ownedBy', () => {
    const releases = '  07/30/2018 as Standard  ';
    const images = ['https://cdn.botwey.com/b', 'https://cdn.botwey.com/a'];
    const [figure] = parseFigures([{ ...base, Releases: releases,
      imagenes: [{ url: images[0] }, { url: 'https://cdn.botwey.com.invalid/a' },
        { url: 'https://user@cdn.botwey.com/c' }, { original: images[0] }, { url: images[1] }],
      stats: { 'Owned by': 0, hits: 20 }, dimensiones: { escala: '1/7', altura_mm: 245 }, nombre: 'Unused' }]);
    expect(figure).toMatchObject({ releases, images, stats: { ownedBy: 0 }, scale: '1/7' });
    expect(figure).not.toHaveProperty('name');
    expect(figure).not.toHaveProperty('heightMm');
    expect(figure?.stats).toEqual({ ownedBy: 0 });
  });
});
