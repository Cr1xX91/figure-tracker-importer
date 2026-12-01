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

it('uses supported image sources when the figure has no catalog CDN image', () => {
  const amiami = 'https://img.amiami.jp/images/product/main/figure.jpg';
  const international = 'https://img.amiami.com/images/product/main/figure.jpg';
  const cdn = 'https://cdn.botwey.com/figure.jpg';
  const imagenes = [{ original: amiami }, { url: amiami }, { original: 'https://img.amiami.jp.invalid/other.jpg' }];
  expect(parseFigures([{ ...base, imagenes }])[0]?.images).toEqual([amiami]);
  expect(parseFigures([{ ...base, imagenes: [{ url: international, original: amiami }] }])[0]?.images).toEqual([international]);
  expect(parseFigures([{ ...base, imagenes: [...imagenes, { url: cdn }] }])[0]?.images).toEqual([cdn]);
});

it('normalizes explicit versions and maps the historical Bare Leg category to Prepainted', () => {
  const [explicit, legacy, ordinary] = parseFigures([
    { ...base, Category: 'Bare Leg Bunny Ver.', Version: '  Bare Leg Bunny Ver.  2nd  ' },
    { ...base, Category: 'Bare Leg Bunny Ver.' },
    base,
  ]);
  expect(explicit).toMatchObject({ category: 'Prepainted', version: 'Bare Leg Bunny Ver. 2nd' });
  expect(legacy).toMatchObject({ category: 'Prepainted', version: 'Bare Leg Bunny Ver.' });
  expect(ordinary?.version).toBeNull();
});

it('preserves verified supplier covers and rejects lookalike hosts', () => {
  const plaza = 'https://cdn11.bigcommerce.com/s-89ffd/figure.jpg';
  const animota = 'https://animota.net/cdn/shop/products/figure.jpg';
  const imagenes = [
    { url: plaza },
    { original: animota },
    { url: 'https://cdn11.bigcommerce.com.invalid/figure.jpg' },
    { url: plaza },
  ];
  expect(parseFigures([{ ...base, imagenes }])[0]?.images).toEqual([plaza, animota]);
});
