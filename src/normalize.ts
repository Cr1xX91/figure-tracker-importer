import { createHash } from 'node:crypto';
import { extractLines, extractReleases, extractRoles } from './extract';
import { normalizeDate, type Figure } from './figures';

export function keyFor(value: string) {
  return value.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase();
}

const categories: Readonly<Record<string, string>> = {
  prepainted: 'Prepainted',
  'action dolls': 'Action/Dolls',
  'action/dolls': 'Action/Dolls',
};
const materials: Readonly<Record<string, string>> = {
  abs: 'ABS', 'acrylonitrile butadiene styrene': 'ABS',
  pvc: 'PVC', 'polyvinyl chloride': 'PVC',
};
const displayCategories = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
const countryNames = new Map<string, string>();
for (const first of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
  for (const second of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    const code = first + second;
    const name = displayCategories.of(code);
    if (name && name !== 'Unknown Region') {
      countryNames.set(keyFor(code), name);
      countryNames.set(keyFor(name), name);
    }
  }
}
const currencies = new Set(Intl.supportedValuesOf('currency'));
const releaseKinds = new Map([
  ['standard', 'Standard'], ['limited', 'Limited'], ['exclusive', 'Exclusive'],
  ['limited + exclusive', 'Limited + Exclusive'], ['exclusive + limited', 'Limited + Exclusive'],
]);

function label(value: string) {
  return value.normalize('NFKC').replace(/\s+/gu, ' ').trim();
}

function plain(value: string) {
  const normalized = label(value);
  return normalized && !/\s+as\s+/iu.test(normalized) ? normalized : null;
}

function entityList(values: string[], aliases: Readonly<Record<string, string>> = {}) {
  const entities = new Map<string, string>();
  for (const value of values) {
    const name = plain(value);
    if (!name) continue;
    const key = keyFor(name);
    const canonical = Object.hasOwn(aliases, key) ? aliases[key]! : name;
    if (!entities.has(keyFor(canonical))) entities.set(keyFor(canonical), canonical);
  }
  return [...entities.values()];
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value)
    .sort(([a], [b]) => a < b ? -1 : a === b ? 0 : 1)
    .map(([k,v]) => JSON.stringify(k) + ':' + canonical(v)).join(',') + '}';
  return JSON.stringify(value);
}

function measurement(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function normalize(figure: Figure) {
  const dimensions = figure.dimensions as Record<string, unknown>;
  const rawScale = typeof dimensions.escala === 'string'
    ? label(dimensions.escala).replace(/\s+/gu, '').replace(':', '/') : '';
  const ratio = /^1\/0*([1-9]\d*)$/u.exec(rawScale);
  const roles = (entity: 'company' | 'artist', values: (string | null | undefined)[]) =>
    extractRoles(values, entity).map(value => ({
      label: label(value.label), role: value.role ? keyFor(value.role).replace(/s$/u, '') : null,
    }));
  const releases = extractReleases(figure).map(({ date, type, country, currency, price, ...release }) => {
    const code = currency?.toUpperCase() ?? '';
    const edition = type ? keyFor(type).replace(/\s*\+\s*/gu, ' + ') : '';
    return {
      ...release,
      released_on: normalizeDate(date ?? ''),
      type: releaseKinds.get(edition) ?? null,
      country: country ? countryNames.get(keyFor(country)) ?? null : null,
      currency: currencies.has(code) ? code : null,
      price: currencies.has(code) ? price : null,
    };
  });
  return {
    // The corrective migration remaps existing snapshots in place.
    revision: createHash('sha256').update('v1\n' + canonical(figure.source)).digest('hex'),
    scale: ratio ? `1/${ratio[1]}` : null,
    category: entityList(figure.category ? [figure.category] : [], categories)[0] ?? null,
    origin: figure.origin ? plain(figure.origin) : null,
    characters: entityList(figure.characters),
    materials: entityList(figure.materials, materials),
    companies: roles('company', figure.companies),
    artists: roles('artist', figure.artists),
    lines: extractLines(figure.classifications).map(line => ({
      label: label(line.label), productNumber: line.productNumber?.toUpperCase() ?? null,
    })),
    measurements: {
      height_mm: measurement(dimensions.altura_mm),
      height_in: measurement(dimensions.altura_in),
      full_size_height_m: measurement(dimensions.altura_real_m),
    },
    releases,
    references: [...new Set(releases.flatMap(({ details }) =>
      [...details.matchAll(/(?<!\d)\d{13}(?!\d)/gu)].map(match => match[0])))],
  };
}

export type NormalizedFigure = ReturnType<typeof normalize>;
