import { z } from 'zod';

const janCode = z.union([z.string(), z.number().int().nonnegative()])
  .transform(String).pipe(z.string().trim().regex(/^(?:\d{8}|\d{13})$/u));
const price = z.object({
  amount: z.union([z.string(), z.number().finite()]).transform(String)
    .pipe(z.string().trim().regex(/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,4})?$/u)
      .refine(value => Number(value.replaceAll(',', '')) > 0)),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/u),
});
export const releaseEntries = z.union([z.string(), z.array(z.object({
  date: z.string().trim().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u)
    .refine(value => releaseDate(value) === value).nullish(),
  region: z.string().trim().regex(/^[^·•()\n]+$/u).nullish(),
  kind: z.string().trim().regex(/^[^·•()\n]+$/u).nullish(),
  officialPrice: price.nullish(),
  jan: janCode.nullish(),
}))]).nullish();

export function releaseDate(line: string) {
  const value = line.trimStart();
  const iso = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?=[\s·•(]|$)/u.exec(value);
  const legacy = /^(\d{1,2})(?:\/(\d{1,2}))?\/(\d{4})(?=[\s·•(]|$)/u.exec(value);
  const year = iso?.[1] ?? legacy?.[3];
  if (!year || Number(year) < 1900) return null;
  const month = (iso?.[2] ?? legacy![1]!).padStart(2, '0');
  const day = (iso?.[3] ?? legacy?.[2])?.padStart(2, '0');
  const full = [year, month, day ?? '01'].join('-');
  if (new Date(full + 'T00:00:00Z').toJSON()?.slice(0, 10) !== full) return null;
  return day ? full : full.slice(0, 7);
}

const splitLines = (text: string) => text.split(/\r?\n/u).filter(line => line.trim());
const noOffer = (part: string) => !/^\s*AmiAmi(?:\s+descuento)?\s*:/iu.test(part);
const comparable = (line: string) =>
  line.split(/[·•]/u).filter(noOffer).map(part => part.trim()).sort().join(' · ');

export function releaseFacts(line: string) {
  const official = line.split(/[·•]/u).filter(noOffer).join(' · ');
  const matched = /(?:^|[^\d,.])((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,4})?)\s+([A-Z]{3})\b/u.exec(official);
  const amount = matched && Number(matched[1]!.replaceAll(',', '')) > 0 ? matched[1]! : null;
  return {
    date: releaseDate(line),
    region: /\(([^()]+)\)/u.exec(line)?.[1]?.trim() ?? null,
    kind: /\bas\s+([^·•(]+)/iu.exec(line)?.[1]?.trim() ?? null,
    price: amount ? `${amount} ${matched![2]}` : null,
    currency: amount ? matched![2]! : null,
    jan: /(?:^|[^\d])(?:JAN:\s*)?(\d{13}|\d{8})(?!\d)/iu.exec(official)?.[1] ?? null,
  };
}

export function normalizeReleases(value: z.output<typeof releaseEntries>, barcode: unknown) {
  const text = Array.isArray(value) ? value.map(release => {
    const description = [release.date, release.kind && `as ${release.kind}`, release.region && `(${release.region})`]
      .filter(Boolean).join(' ');
    const official = release.officialPrice;
    return [description, official && `${official.amount} ${official.currency}`, release.jan].filter(Boolean).join(' · ');
  }).filter(Boolean).join('\n') : value ?? null;
  const jan = janCode.safeParse(barcode);
  if (!jan.success) return text;
  if (!text?.trim()) return jan.data;
  const lines = splitLines(text);
  if (lines.length !== 1 || releaseFacts(lines[0]!).jan) return text;
  return `${text.trimEnd()} · ${jan.data}`;
}

export function releaseWarnings(text: string | null) {
  const entries = splitLines(text ?? '').map(releaseFacts);
  const fields = ['date', 'price', 'currency', 'jan'] as const;
  return fields.filter(key => !entries.length || entries.some(entry => !entry[key]));
}

export function mergeReleases(existing: string | null, imported: string | null) {
  if (!imported?.trim()) return existing;
  if (!existing?.trim() || existing === imported) return imported;
  const merged = splitLines(existing);
  for (const line of splitLines(imported)) {
    if (merged.some(previous => previous.trim() === line.trim())) continue;
    const candidate = releaseFacts(line);
    const sameRelease = merged.flatMap((previous, index) => {
      const facts = releaseFacts(previous);
      return candidate.date && candidate.date === facts.date
        && (candidate.jan || facts.jan) && (!candidate.jan || !facts.jan || candidate.jan === facts.jan)
        && candidate.region === facts.region
        && (!candidate.kind || !facts.kind || candidate.kind === facts.kind) ? [index] : [];
    });
    if (sameRelease.length !== 1) {
      merged.push(line);
      continue;
    }
    const index = sameRelease[0]!;
    const previous = merged[index]!;
    const facts = releaseFacts(previous);
    const original = comparable(line);
    const before = comparable(previous);
    if (original === before && line.trim().length <= previous.trim().length) continue;
    if (facts.price && candidate.price && facts.price !== candidate.price) {
      merged.push(line);
      continue;
    }
    const extras = line.split(/[·•]/u).map(part => part.trim()).filter(part => !noOffer(part));
    const additions = [
      !facts.price && candidate.price,
      !facts.jan && candidate.jan,
      ...extras.filter(part => !previous.includes(part)),
    ].filter(Boolean);
    if (original !== before && !additions.length && candidate.price === facts.price) {
      merged.push(line);
    } else if (additions.length) {
      merged[index] = [previous.trimEnd(), ...additions].join(' · ');
    }
  }
  return merged.join('\n');
}
