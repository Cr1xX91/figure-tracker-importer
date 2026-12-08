import { addAmiamiOffer, amiamiOffer } from './amiami-prices';
import { z } from 'zod';
import { normalizeFigure } from './normalize';
import { normalizeReleases, releaseEntries, releaseWarnings } from './releases';

const names = z.union([z.string(), z.array(z.string())]).nullish();
const image = z.union([z.string().transform(url => ({ url })),
  z.object({ url: z.unknown().optional(), original: z.unknown().optional() })]);
const schema = z.object({
  uuid: z.string().trim().pipe(z.uuid()).transform(value => value.toLowerCase()),
  Category: z.string().trim().min(1),
  Version: z.string().nullish(),
  Character: names,
  Characters: names,
  Classification: z.string().nullish(),
  Classifications: z.string().nullish(),
  Company: names,
  Companies: names,
  Materials: names,
  Origin: z.string().trim().min(1),
  Releases: releaseEntries,
  JAN: z.unknown().optional(),
  ProductCode: z.unknown().optional(),
  source_url: z.string().trim().nullish(),
  AmiAmiOffer: amiamiOffer.optional(),
  Artistas: names,
  dimensiones: z.object({ escala: z.string().nullish() }).nullish(),
  imagenes: z.array(image).nullish(),
  stats: z.object({ 'Owned by': z.number().int().nonnegative().nullish() }).nullish(),
}).superRefine((value, context) => {
  if (value.AmiAmiOffer && (value.AmiAmiOffer.jan !== value.JAN || value.AmiAmiOffer.sku !== value.ProductCode)) {
    context.addIssue({ code: 'custom', path: ['AmiAmiOffer'], message: 'Offer must match the input SKU and JAN' });
  }
  if (!(value.Classification?.trim() || value.Classifications?.trim())) {
    context.addIssue({ code: 'custom', path: ['Classification'], message: 'Missing classification' });
  }
});

function provenance(value: string | null | undefined) {
  if (!value) return null;
  const parsed = z.url({ protocol: /^https$/u }).safeParse(value);
  if (!parsed.success) return null;
  const url = new URL(parsed.data);
  return url.username || url.password ? null : url.href;
}

export function parseFigures(input: unknown) {
  const source = z.array(z.record(z.string(), z.unknown())).nonempty().parse(input);
  const values = z.array(schema).parse(source);
  return values.map((value, index) => {
    const releases = normalizeReleases(value.Releases, value.JAN);
    const figure = normalizeFigure({
      id: value.uuid,
      category: value.Category,
      version: value.Version,
      characterLabels: [...(Array.isArray(value.Character) ? value.Character : [value.Character]),
        ...(Array.isArray(value.Characters) ? value.Characters : [value.Characters])],
      classification: value.Classification?.trim() || value.Classifications!,
      companyLabels: [value.Company, value.Companies].flat(),
      materialLabels: [value.Materials].flat(),
      origin: value.Origin,
      scale: value.dimensiones?.escala,
      releases: value.AmiAmiOffer ? addAmiamiOffer(releases, value.AmiAmiOffer) : releases,
      imageUrls: value.imagenes ?? [],
      ownedBy: value.stats?.['Owned by'],
      artistLabels: [value.Artistas].flat(),
    });
    return { ...figure, sourceUrl: provenance(value.source_url), source: source[index]! };
  });
}

export function sourceProfile(record: Record<string, unknown>) {
  const id = typeof record.uuid === 'string' ? record.uuid.trim().toLowerCase() : undefined;
  const urls: string[] = Array.isArray(record.imagenes)
    ? record.imagenes.flatMap(image => typeof image === 'string' ? [image] : typeof image?.url === 'string' ? [image.url] : [])
    : [];
  return { id, urls };
}

export type Figure = ReturnType<typeof parseFigures>[number];

export function completenessWarnings(figure: Figure) {
  const catalog = [
    ['Character', figure.characters.length],
    ['Company', figure.companies.length],
    ['Artistas', figure.artists.length],
    ['Materials', figure.materials.length],
    ['dimensiones.escala', figure.scale],
  ] as const;
  return [...catalog.filter(([, value]) => !value).map(([field]) => field),
    ...(figure.source.source_url && !figure.sourceUrl ? ['source_url'] : []),
    ...releaseWarnings(figure.releases).map(field => 'Releases.' + field)];
}
