import { z } from 'zod';

const amount = z.union([z.number().positive().finite(), z.string().trim().regex(/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,4})?$/u)])
  .transform(value => String(value).replaceAll(',', ''))
  .pipe(z.string().regex(/^\d{1,12}(?:\.\d{1,4})?$/u).refine(value => Number(value) > 0));
const currency = z.string().regex(/^[A-Z]{3}$/u);
const jan = z.string().regex(/^\d{8,14}$/u);
const sku = z.string().regex(/^FIGURE-\d+$/u);

export const amiamiOffer = z.object({
  sku,
  jan,
  month: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/u),
  amount,
  currency,
  kind: z.enum(['store', 'discount']),
});
export type AmiamiOffer = z.input<typeof amiamiOffer>;

function jsonScript(html: string, id: 'item-json-ld' | '__NEXT_DATA__'): unknown {
  const match = new RegExp(`<script\\b[^>]*\\bid=["']${id}["'][^>]*>([\\s\\S]*?)<\\/script>`, 'iu').exec(html);
  return match?.[1] ? JSON.parse(match[1]) : null;
}

const sourceItem = z.object({
  props: z.object({ pageProps: z.object({ item: z.object({
    janCode: jan,
    name: z.string().optional(),
    regularPrice: amount.nullish(),
  }) }) }),
});
const sourceOffer = z.object({
  offers: z.object({ url: z.url(), price: amount, priceCurrency: currency }),
});

/** Read the public storefront snapshot. A blocked page or placeholder offer supplies no price. */
export function extractAmiamiOffer(html: string, identity: Pick<AmiamiOffer, 'sku' | 'jan' | 'month'>): AmiamiOffer | undefined {
  try {
    const item = sourceItem.parse(jsonScript(html, '__NEXT_DATA__')).props.pageProps.item;
    const { offers } = sourceOffer.parse(jsonScript(html, 'item-json-ld'));
    const url = new URL(offers.url);
    const [, listedYear, listedMonth] = /《(?:(\d{4}|\d{2})年)?(\d{1,2})月[^》]*予約[^》]*》/u
      .exec(item.name?.normalize('NFKC') ?? '') ?? [];
    const yearMatches = !listedYear || identity.month.slice(0, 4).endsWith(listedYear);
    if (url.hostname !== 'store.shopping.yahoo.co.jp'
      || url.pathname.toLowerCase() !== `/amiami/${identity.sku.toLowerCase()}.html`
      || !yearMatches
      || item.janCode !== identity.jan
      || (listedMonth && Number(listedMonth) !== Number(identity.month.slice(5)))) return;
    return amiamiOffer.parse({
      ...identity, amount: offers.price, currency: offers.priceCurrency,
      kind: item.regularPrice && Number(offers.price) < Number(item.regularPrice) ? 'discount' : 'store',
    });
  } catch {
    return undefined;
  }
}

function groupAmount(normalized: string) {
  const [whole, decimals] = normalized.split('.');
  const grouped = whole!.replace(/\B(?=(\d{3})+(?!\d))/gu, ',');
  return decimals ? `${grouped}.${decimals}` : grouped;
}

export function addAmiamiOffer(releases: string | null, offer: AmiamiOffer): string | null {
  const verified = amiamiOffer.parse(offer);
  if (!releases) return releases;
  // An estimate belongs to a unique month + JAN, never to a different day or edition.
  const lines = releases.split('\n');
  const matches = lines.flatMap((line, index) =>
    line.trimStart().startsWith(verified.month)
      && /^\d{4}-\d{2}(?=\s|[·•]|$)/u.test(line.trimStart())
      && line.split(/[·•]/u).some(token => token.trim() === verified.jan) ? [index] : [],
  );
  if (matches.length !== 1) return releases;
  const index = matches[0]!;
  const line = lines[index]!;
  if (/\b\d[\d,.]*\s+[A-Z]{3}\b/u.test(line)) return releases;
  const label = verified.kind === 'discount' ? 'AmiAmi descuento' : 'AmiAmi';
  lines[index] = `${line.trimEnd()} · ${label}: ${groupAmount(verified.amount)} ${verified.currency}`;
  return lines.join('\n');
}
