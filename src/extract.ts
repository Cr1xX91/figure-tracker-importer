const separator = /,\s*/u;
const numberSuffix = /\s*\(\s*#\s*([a-z0-9][a-z0-9._/-]*)\s*\)\s*$/iu;
const companyRoles = 'manufacturers?|distributors?|publishers?|retailers?|licensors?';
const artistRoles = 'sculptors?|illustrators?|painters?|designers?';

export type NamedRole = { label: string; role: string | null };

export function extractClassification(value: string) {
  return value.split(separator, 1)[0]!
    .replace(/\s+as\s+product lines?$/iu, '').replace(numberSuffix, '').trim();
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
