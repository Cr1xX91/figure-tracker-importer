import { extractClassification, extractRoles } from './extract';

type Label = string | null | undefined;

interface FigureInput {
  id: string;
  category: string;
  version: Label;
  characterLabels: Label[];
  classification: string;
  companyLabels: Label[];
  materialLabels: Label[];
  origin: string;
  scale: Label;
  releases: string | null;
  imageUrls: { url?: unknown; original?: unknown }[];
  ownedBy: number | null | undefined;
  artistLabels: Label[];
}

const label = (value: string) => value.normalize('NFKC').replace(/\s+/gu, ' ').trim();
export const keyFor = (value: string) => label(value).toLowerCase();
const split = (values: Label[]) => values.flatMap(value => value?.split(',') ?? []);
const unique = (values: string[]) => [...new Map(values.map(label).filter(Boolean)
  .map(value => [keyFor(value), value])).values()];

function imageFromHost(value: unknown, ...hostnames: string[]): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && hostnames.includes(url.hostname)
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
  const categoryKey = keyFor(category);
  const legacyBareLeg = categoryKey === 'bare leg bunny ver.';
  const version = input.version ? label(input.version) : '';

  const cdnImages = input.imageUrls.map(image => image.url)
    .filter(url => imageFromHost(url, 'cdn.botwey.com'));
  const isFallbackImage = (url: unknown): url is string => imageFromHost(url,
    'img.amiami.com', 'img.amiami.jp', 'item-shopping.c.yimg.jp', 'cdn11.bigcommerce.com', 'animota.net',
    'www.atpress.ne.jp', 'stat.ameba.jp', 'figurefanzero.files.wordpress.com',
    'media1.nin-nin-game.com', 'media2.nin-nin-game.com', 'media3.nin-nin-game.com',
    'resize.cdn.otakumode.com');
  const images = cdnImages.length ? cdnImages : [...new Set(input.imageUrls
    .map(({ url, original }) => isFallbackImage(url) ? url : original)
    .filter(isFallbackImage))];

  return {
    id: input.id,
    category: legacyBareLeg ? 'Prepainted' : categoryKey === 'action dolls' ? 'Action/Dolls' : category,
    version: version || (legacyBareLeg ? 'Bare Leg Bunny Ver.' : null),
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
    images,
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
  versionId: number | null;
  releases: string | null;
  coverImage: string | null;
  images: string[];
  stats: { ownedBy?: number };
}
