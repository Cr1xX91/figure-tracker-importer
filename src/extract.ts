import type { Figure } from './figures';

const separator = /,\s*/u;
const numberSuffix = /\s*\(\s*#\s*([a-z0-9][a-z0-9._/-]*)\s*\)\s*$/iu;
const companyRoles = 'manufacturers?|distributors?|publishers?|retailers?|licensors?';
const artistRoles = 'sculptors?|illustrators?|painters?|designers?';

export type NamedRole = { label: string; role: string | null };

export function extractLines(values: (string | null | undefined)[]) {
  return values.flatMap(value => {
    if (!value) return [];
    return value.split(separator).map(entry => {
      const part = entry.replace(/\s+as\s+product lines?$/iu, '');
      const suffix = numberSuffix.exec(part);
      return { label: part.replace(numberSuffix, '').trim(), productNumber: suffix?.[1] ?? null };
    }).filter(line => line.label && !/\s+as\s+/iu.test(line.label));
  });
}

export function extractRoles(values: (string | null | undefined)[], entity: 'company' | 'artist') {
  const roles = entity === 'company' ? companyRoles : artistRoles;
  const pattern = new RegExp(`(.+?)\\s+as\\s+(${roles})\\s*(?:[,;]\\s*)?`, 'giu');
  return values.flatMap<NamedRole>(value => {
    if (!value) return [];
    if (!/\s+as\s+/iu.test(value)) return [{ label: value.trim(), role: null }];
    const matches = [...value.matchAll(pattern)];
    if (matches.map(match => match[0]).join('') !== value) return [];
    return matches.flatMap(match => {
      const names = match[1]!.trim().replace(/^and\s+/iu, '');
      if (/\s+as\s+/iu.test(names)) return [];
      const list = entity === 'artist' || /s$/iu.test(match[2]!) ? names.split(separator) : [names];
      return list.filter(Boolean).map(label => ({ label, role: match[2]! }));
    });
  });
}

export function extractReleases(figure: Figure) {
  const segments = figure.release_details?.split(/(?=\b\d{2}\/\d{2}\/\d{4}\s+as\s)/iu).filter(Boolean)
    ?? (figure.release_date ? [''] : []);
  return segments.map((details, index) => {
    const prefix = /^([\d/]+)\s+as\s+([^()]+?)\s*\(([^()]+)\)/iu.exec(details);
    const price = /(?:^|[^\d,])([0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?)\s+([A-Z]{3})\b/u.exec(details);
    return {
      position: index + 1, details,
      date: (index === 0 ? figure.release_date : null) ?? prefix?.[1] ?? null,
      type: prefix?.[2] ?? null, country: prefix?.[3] ?? null,
      price: price?.[1]?.replaceAll(',', '') ?? null, currency: price?.[2] ?? null,
    };
  });
}
