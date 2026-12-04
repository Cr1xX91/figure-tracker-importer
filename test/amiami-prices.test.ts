import { expect, it } from 'vitest';
import { addAmiamiOffer, extractAmiamiOffer } from '../src/amiami-prices';
import { parseFigures } from '../src/figures';

const identity = { sku: 'FIGURE-211435', jan: '4595316221523', month: '2027-04' } as const;
const offer = { ...identity, amount: '27,170', currency: 'JPY', kind: 'discount' } as const;
const release = '2027-04 · 4595316221523';

function snapshot(price: string | number, sku = identity.sku as string, jan = identity.jan as string) {
  return `<script type="application/ld+json" id="item-json-ld">${JSON.stringify({
    offers: { price, priceCurrency: 'JPY', url: `https://store.shopping.yahoo.co.jp/amiami/${sku.toLowerCase()}.html` },
  })}</script><script id="__NEXT_DATA__">${JSON.stringify({
    props: { pageProps: { item: { janCode: jan, regularPrice: 28600 } } },
  })}</script>`;
}

it('extracts the public offer, checks SKU and JAN, and recognizes a discount against the same storefront regular price', () => {
  expect(extractAmiamiOffer(snapshot('27,170'), identity)).toEqual({ ...offer, amount: '27170' });
  expect(extractAmiamiOffer(snapshot(28600), identity)?.kind).toBe('store');
  expect(extractAmiamiOffer(snapshot(0), identity)).toBeUndefined();
  expect(extractAmiamiOffer(snapshot(27170, 'FIGURE-11111'), identity)).toBeUndefined();
  expect(extractAmiamiOffer(snapshot(27170, identity.sku, '4595316221516'), identity)).toBeUndefined();
  expect(extractAmiamiOffer('<html>Unavailable</html>', identity)).toBeUndefined();
});

it('preserves currency and decimal precision and updates only the unique month and JAN', () => {
  const multiple = `2027-01 · 4595316221431\n${release}`;
  expect(addAmiamiOffer(multiple, { ...offer, amount: '1,250.50', currency: 'USD', kind: 'store' }))
    .toBe(`${multiple} · AmiAmi: 1,250.50 USD`);
  expect(addAmiamiOffer(release, offer)).toBe(`${release} · AmiAmi descuento: 27,170 JPY`);
  expect(addAmiamiOffer('2027-04-15 · 4595316221523', offer)).toBe('2027-04-15 · 4595316221523');
  expect(addAmiamiOffer(`${release}\n${release}`, offer)).toBe(`${release}\n${release}`);
  expect(addAmiamiOffer(`${release} · 28,600 JPY`, offer)).toBe(`${release} · 28,600 JPY`);
  expect(() => addAmiamiOffer(release, { ...offer, amount: '1.250,50' })).toThrow();
});

it('normalizes an enriched input and rejects a cross-edition price', () => {
  const input = {
    uuid: 'ea4c9967-24a1-48f1-9dde-aceb8ffb9f62', Category: 'Prepainted',
    Origin: 'High School D×D HERO', Classification: 'Scale Figure',
    JAN: identity.jan, ProductCode: identity.sku, Releases: release,
    AmiAmiOffer: offer,
  };
  expect(parseFigures([input])[0]?.releases).toContain('AmiAmi descuento: 27,170 JPY');
  expect(() => parseFigures([{ ...input, JAN: '4595316221516' }])).toThrow();
});

it('rejects a storefront month different from the matched release', () => {
  const wrongMonth = snapshot(27170).replace('"janCode":', '"name":"フィギュア《０５月予約》","janCode":');
  const wrongYear = wrongMonth.replace('０５月', '２０２８年０４月');
  expect(extractAmiamiOffer(wrongMonth, identity)).toBeUndefined();
  expect(extractAmiamiOffer(wrongYear, identity)).toBeUndefined();
});
