import { createHash } from 'node:crypto';
import { normalizeDate, type Figure } from './figures';

export type Relation = { label: string; role: string | null };
const companyRoles = 'Manufacturer|Distributor|Publisher|Retailer|Licensor';

export function keyFor(value: string) {
  return value.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase();
}

function associations(values: string[], isArtist: boolean): Relation[] {
  return values.flatMap<Relation>(value => {
    if (isArtist) {
      const match = /^(.*?)\s+as\s+(Sculptors?|Illustrators?|Painters?|Designers?)$/iu.exec(value);
      if (!match) return [{ label: value, role: null }];
      const role = match[2]!.toLowerCase().replace(/s$/u, '');
      return match[1]!.split(/,\s*/u).filter(Boolean).map(label => ({ label, role }));
    }
    const match = [...value.matchAll(new RegExp(`(.+?)\\s+as\\s+(${companyRoles})\\s*`, 'giu'))];
    if (!match.length || match.map(part => part[0]).join('') !== value) return [{ label: value, role: null }];
    return match.map(part => ({ label: part[1]!.trim(), role: part[2]!.toLowerCase() }));
  });
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value)
    .sort(([a], [b]) => a < b ? -1 : a === b ? 0 : 1)
    .map(([k,v]) => JSON.stringify(k) + ':' + canonical(v)).join(',') + '}';
  return JSON.stringify(value);
}

export function normalize(figure: Figure) {
  const scale = ("escala" in figure.dimensions && typeof figure.dimensions.escala === "string" ? figure.dimensions.escala : "").replace(/\s+/gu, '').replace(':', '/') ?? null;
  const releaseText = figure.release_details;
  const segments = releaseText?.split(/(?=\b\d{2}\/\d{2}\/\d{4}\s+as\s)/iu).filter(Boolean)
    ?? (figure.release_date ? [''] : []);
  const releases = segments.map((details, index) => {
    const prefix = /^([\d/]+)\s+as\s+([^()]+?)\s*\(([^()]+)\)/iu.exec(details);
    const price = /(?:^|[^\d,])([0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?)\s+([A-Z]{3})\b/u.exec(details);
    return {
      position: index + 1, details,
      released_on: (index === 0 ? figure.release_date : null) ?? normalizeDate(prefix?.[1] ?? ''),
      type: prefix?.[2] ?? null, country: prefix?.[3] ?? null,
      price: price?.[1]?.replaceAll(',', '') ?? null, currency: price?.[2] ?? null,
    };
  });
  return {
    // Include a normalization version so a new mapping can produce a separate revision.
    revision: createHash('sha256').update('v1\n' + canonical(figure.source)).digest('hex'),
    scale: scale && /^1\/[1-9]\d*$/u.test(scale) ? scale : null,
    companies: associations(figure.companies.filter((v): v is string => !!v), false),
    artists: associations(figure.artists, true),
    lines: figure.classifications.flatMap(value => value?.replace(/\s+as\s+Product lines?$/iu, '').split(/,\s*/u) ?? []),
    releases,
    references: [...new Set(segments.flatMap(value => [...value.matchAll(/(?<!\d)\d{13}(?!\d)/gu)].map(match => match[0])))],
  };
}
