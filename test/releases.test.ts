import { expect, it } from 'vitest';
import { mergeReleases, releaseWarnings } from '../src/releases';

it('keeps the historical launches and adds a verified official price without replacing a shop offer', () => {
  const existing = '2027-04 · 4595316221523 · AmiAmi descuento: 27,170 JPY\n2028-10 · 4595316221523 · 30,000 JPY';
  const candidate = '2027-04 · 28,600 JPY · 4595316221523';
  const enriched = mergeReleases(existing, candidate);
  expect(enriched).toBe('2027-04 · 4595316221523 · AmiAmi descuento: 27,170 JPY · 28,600 JPY\n2028-10 · 4595316221523 · 30,000 JPY');
  expect(mergeReleases(enriched, candidate)).toBe(enriched);
});

it('keeps separate markets, release dates and incompatible entries for review', () => {
  const original = '2027-04 (Japan) · 4595316221523 · 28,600 JPY';
  const newEdition = '2028-04 as Rerelease (Japan) · 4595316221523 · 30,000 JPY';
  const us = '2027-04 (U.S.) · 4595316221523 · 239.99 USD';
  expect(mergeReleases(original, newEdition + '\n' + us)).toBe([original, newEdition, us].join('\n'));
  expect(mergeReleases(original, null)).toBe(original);
});

it('warns by field for every release and excludes explicit retail offers', () => {
  expect(releaseWarnings('2027-04 · 4595316221523 · AmiAmi: 27,170 JPY'))
    .toEqual(['price', 'currency']);
  expect(releaseWarnings('2027-02-30 · 4595316221523 · 0 JPY'))
    .toEqual(['date', 'price', 'currency']);
  expect(releaseWarnings('2027-04 (Japan)28,600 JPY · 4595316221523\n2028-01'))
    .toEqual(['price', 'currency', 'jan']);
});

it('adds a missing barcode to a unique compatible launch without discarding its price', () => {
  const existing = '2027-04 (Japan) · 28,600 JPY';
  const newEntry = '2027-04 (Japan) · 4595316221523';
  expect(mergeReleases(existing, newEntry)).toBe(existing + ' · 4595316221523');
  expect(mergeReleases(existing + '\n2027-04 (Japan) · 31,000 JPY', newEntry))
    .toBe(existing + '\n2027-04 (Japan) · 31,000 JPY\n' + newEntry);
});
