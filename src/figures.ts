import { z } from 'zod';

const text = z.string().trim().transform(value => value.replace(/\s+/gu, ' '));
const list = text.transform(value => value.split(/,\s*/u).filter(Boolean));
const opaque = z.record(z.string(), z.unknown());
const originalObject = z.custom<Record<string, unknown>>(
  value => value !== null && typeof value === 'object' && !Array.isArray(value),
);

const sourceFigure = z.looseObject({
  uuid: z.string().trim().pipe(z.uuid()).transform(value => value.toLowerCase()),
  nombre: text.nullish(),
  Category: text.nullish(),
  Character: list.nullish(),
  Characters: list.nullish(),
  Classification: text.nullish(),
  Classifications: text.nullish(),
  Company: text.nullish(),
  Companies: text.nullish(),
  Materials: list.nullish(),
  Origin: text.nullish(),
  Releases: text.nullish(),
  release_date: text.nullish(),
  Various: text.nullish(),
  Artistas: z.array(text).nullish(),
  dimensiones: z.looseObject({ escala: text.nullish() }).nullish(),
  imagenes: z.array(z.looseObject({
    url: z.url({ protocol: /^https?$/u }),
    original: z.url({ protocol: /^https?$/u }).nullish(),
  })).nullish(),
  stats: opaque.nullish(),
});

export function normalizeDate(value: string): string | null {
  const parts = /^(\d{2})\/(\d{2})\/(\d{4})$/u.exec(value);
  const date = parts ? `${parts[3]}-${parts[1]}-${parts[2]}` : value;
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(date) || date.startsWith('0000')) return null;
  const parsed = new Date(date);
  return Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== date ? null : date;
}

export function parseFigures(input: unknown) {
  const originals = z.array(originalObject).nonempty().parse(input);
  const figures = z.array(sourceFigure).parse(originals);
  const seen = new Set<string>();

  return figures.map((figure, index) => {
    if (seen.has(figure.uuid)) throw new Error(`Registro ${index + 1}: UUID duplicado`);
    seen.add(figure.uuid);
    const releaseDate = figure.release_date
      ? normalizeDate(figure.release_date)
      : normalizeDate(figure.Releases?.slice(0, 10) ?? '');
    if (figure.release_date && !releaseDate) {
      throw new Error(`Registro ${index + 1}: release_date inválida`);
    }

    return {
      id: figure.uuid,
      name: figure.nombre || null,
      category: figure.Category || null,
      characters: [...new Set([...(figure.Character ?? []), ...(figure.Characters ?? [])])],
      classifications: [...new Set([figure.Classification, figure.Classifications].filter(Boolean))],
      companies: [...new Set([figure.Company, figure.Companies].filter(Boolean))],
      materials: figure.Materials ?? [],
      origin: figure.Origin || null,
      release_details: figure.Releases || null,
      release_date: releaseDate,
      notes: figure.Various || null,
      artists: (figure.Artistas ?? []).filter(Boolean),
      dimensions: figure.dimensiones ?? {},
      images: figure.imagenes ?? [],
      stats: figure.stats ?? {},
      source: originals[index]!,
    };
  });
}

export type Figure = ReturnType<typeof parseFigures>[number];
