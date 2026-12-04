import { addAmiamiOffer, amiamiOffer } from './amiami-prices';
import { z } from 'zod';
import { normalizeFigure } from './normalize';

const names = z.union([z.string(), z.array(z.string())]).nullish();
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
  Releases: z.string().nullish(),
  JAN: z.unknown().optional(),
  ProductCode: z.unknown().optional(),
  AmiAmiOffer: amiamiOffer.optional(),
  Artistas: names,
  dimensiones: z.object({ escala: z.string().nullish() }).nullish(),
  imagenes: z.array(z.object({ url: z.unknown().optional(), original: z.unknown().optional() })).nullish(),
  stats: z.object({ 'Owned by': z.number().int().nonnegative().nullish() }).nullish(),
}).superRefine((value, context) => {
  if (value.AmiAmiOffer && (value.AmiAmiOffer.jan !== value.JAN || value.AmiAmiOffer.sku !== value.ProductCode)) {
    context.addIssue({ code: 'custom', path: ['AmiAmiOffer'], message: 'Offer must match the input SKU and JAN' });
  }
  if (!(value.Classification?.trim() || value.Classifications?.trim())) {
    context.addIssue({ code: 'custom', path: ['Classification'], message: 'Missing classification' });
  }
});

export function parseFigures(input: unknown) {
  const values = z.array(schema).nonempty().parse(input);
  return values.map(value => normalizeFigure({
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
    releases: value.AmiAmiOffer ? addAmiamiOffer(value.Releases ?? null, value.AmiAmiOffer) : value.Releases ?? null,
    imageUrls: value.imagenes ?? [],
    ownedBy: value.stats?.['Owned by'],
    artistLabels: [value.Artistas].flat(),
  }));
}

export function sourceProfile(record: Record<string, unknown>) {
  const id = typeof record.uuid === 'string' ? record.uuid.trim().toLowerCase() : undefined;
  const urls: string[] = Array.isArray(record.imagenes)
    ? record.imagenes.flatMap(image => typeof image?.url === 'string' ? [image.url] : [])
    : [];
  return { id, urls };
}

export type Figure = ReturnType<typeof parseFigures>[number];
