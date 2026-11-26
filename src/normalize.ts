import { extractClassification, extractRoles } from './extract';

type Label = string | null | undefined;

interface FigureInput {
  id: string;
  category: string;
  characterLabels: Label[];
  classification: string;
  companyLabels: Label[];
  materialLabels: Label[];
  origin: string;
  scale: Label;
  releases: string | null;
  imageUrls: unknown[];
  ownedBy: number | null | undefined;
  artistLabels: Label[];
}

const label = (value: string) => value.normalize('NFKC').replace(/\s+/gu, ' ').trim();
export const keyFor = (value: string) => label(value).toLowerCase();
const split = (values: Label[]) => values.flatMap(value => value?.split(',') ?? []);
const unique = (values: string[]) => [...new Map(values.map(label).filter(Boolean)
  .map(value => [keyFor(value), value])).values()];

function cdnImage(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && url.hostname === 'cdn.botwey.com'
      && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function normalizeFigure(input: FigureInput) {
  const classification = extractClassification(label(input.classification));
  if (!classification) throw new Error('Empty classification');
  const scale = /^1\s*[/ :]\s*0*([1-9]\d*)$/u.exec(label(input.scale ?? ''));
  const artists = extractRoles(input.artistLabels.filter((value): value is string => !!value).map(label), 'artist')
    .map(({ label: name, role }) => {
      const singular = role?.toLowerCase().replace(/s$/u, '');
      return { name, role: singular ? singular[0]!.toUpperCase() + singular.slice(1) : null };
    });
  const category = label(input.category);
  return {
    id: input.id,
    category: keyFor(category) === 'action dolls' ? 'Action/Dolls' : category,
    characters: unique(split(input.characterLabels)),
    classification,
    companies: unique(extractRoles(input.companyLabels.filter((value): value is string => !!value).map(label), 'company')
      .map(company => company.label)),
    artists,
    materials: unique(split(input.materialLabels).map(value => {
      const key = keyFor(value);
      if (key === 'abs' || key === 'acrylonitrile butadiene styrene') return 'ABS';
      if (key === 'pvc' || key === 'polyvinyl chloride') return 'PVC';
      return value;
    })),
    origin: label(input.origin),
    scale: scale ? `1/${scale[1]}` : null,
    releases: input.releases,
    images: input.imageUrls.filter(cdnImage),
    stats: input.ownedBy == null ? {} : { ownedBy: input.ownedBy },
  };
}

export interface FigureResponse {
  id: string;
  artistIds: number[];
  categoryId: number;
  characterIds: number[];
  classificationId: number;
  companyIds: number[];
  materialIds: number[];
  originId: number;
  scaleId: number | null;
  releases: string | null;
  images: string[];
  stats: { ownedBy?: number };
}
