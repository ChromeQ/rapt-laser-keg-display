import fs from 'node:fs';
import type { IncomingHttpHeaders } from 'node:http';
import { Readable } from 'node:stream';

import { describe, expect, it } from 'vitest';

import {
  fetchProductImage,
  IMAGE_TYPES,
  kegLandName,
  readSearch,
  searchKegLand,
  searchUrl,
  type Product,
} from '../src/kegland.ts';
import { FetchError, type Send } from '../src/safe-fetch.ts';

// A real answer for "sour batch kids" (2026-12-01), trimmed to the fields that
// matter.
const fixture = JSON.parse(
  fs.readFileSync(new URL('fixtures/kegland-suggest-sour-batch-kids.json', import.meta.url), 'utf8')
);
const [sourBatchKids] = fixture.resources.results.products;

const IMAGE_URL =
  'https://cdn.shopify.com/s/files/1/0667/3019/7248/files/KB04513-Fresh3-SourBatchKids-SourAle_FreshWortKitV2.webp?v=1793165084';

const searchOf = (...products: unknown[]) => ({ resources: { results: { products } } });

type Asked = { url: URL; accept: string };

// Answers without the internet, keeping what was asked.
const answering = (status: number, headers: IncomingHttpHeaders, body: string | Buffer) => {
  const asked: Asked[] = [];
  const send: Send = async (url, { accept }) => {
    asked.push({ url: new URL(url), accept });

    return { status, headers, body: Readable.from([Buffer.from(body)]) };
  };

  return { send, asked };
};

const refusalOf = (answer: unknown) => {
  try {
    readSearch(answer);
  } catch (error) {
    expect(error).toBeInstanceOf(FetchError);

    return error as FetchError;
  }

  throw new Error('It was read.');
};

describe('the search', () => {
  it("asks KegLand's search for 5 products", () => {
    expect(searchUrl('sour batch kids').href).toBe(
      'https://kegland.com.au/search/suggest.json?q=sour+batch+kids&resources%5Btype%5D=product&resources%5Blimit%5D=5'
    );
  });

  it('takes the top product, with its picture', () => {
    expect(readSearch(fixture)).toEqual({
      title: 'Fresh3 - Sour Batch Kids - Sour Ale (Fresh Wort Kit)',
      imageUrl: new URL(IMAGE_URL),
    });
  });

  it('passes over products with no picture, and takes the featured image when that’s all there is', () => {
    const noPicture = { ...sourBatchKids, title: 'No picture', image: null, featured_image: null };
    const featuredOnly = { ...sourBatchKids, title: 'Featured only', image: '' };

    expect(readSearch(searchOf(noPicture, featuredOnly))).toEqual({
      title: 'Featured only',
      imageUrl: new URL(IMAGE_URL),
    });
  });

  it('finds nothing in no products, or none with a picture', () => {
    expect(readSearch(searchOf())).toBeNull();
    expect(readSearch(searchOf({ title: 'No picture' }, { image: IMAGE_URL }))).toBeNull();
  });

  it('takes a picture given without https:', () => {
    const product = { ...sourBatchKids, image: IMAGE_URL.replace('https:', '') };

    expect(readSearch(searchOf(product))?.imageUrl.href).toBe(IMAGE_URL);
  });

  it("refuses the top product's picture if it's anywhere else, rather than show another beer", () => {
    for (const image of [
      'https://example.com/beer.png',
      IMAGE_URL.replace('https:', 'http:'),
      '/products/beer.png',
    ]) {
      const error = refusalOf(searchOf({ ...sourBatchKids, image }, sourBatchKids));

      expect(error.failure).toBe('refused');
    }
  });

  it("refuses an answer that isn't a search result", () => {
    for (const answer of [{}, { resources: {} }, searchOf().resources, [], null]) {
      expect(refusalOf(answer).failure).toBe('wrong-type');
    }
  });

  it('says a title on one line, and not too long', () => {
    const product = (title: string) => readSearch(searchOf({ ...sourBatchKids, title }))?.title;

    expect(product('  Pale\nAle\t(Kit)\u0007 ')).toBe('Pale Ale (Kit)');
    expect(product('x'.repeat(200))).toBe(`${'x'.repeat(119)}…`);
  });

  it('searches KegLand for JSON, and reads what comes back', async () => {
    const kegland = answering(
      200,
      { 'content-type': 'application/json; charset=utf-8' },
      JSON.stringify(fixture)
    );

    expect(await searchKegLand('sour batch kids', { send: kegland.send })).toEqual(
      readSearch(fixture)
    );
    expect(kegland.asked).toEqual([
      { url: searchUrl('sour batch kids'), accept: 'application/json' },
    ]);
  });

  it("refuses Cloudflare's challenge page, and is busy on 429", async () => {
    const challenge = answering(403, { 'content-type': 'text/html' }, '<!DOCTYPE html>');
    const busy = answering(429, { 'retry-after': '60' }, '');

    await expect(searchKegLand('sour batch kids', { send: challenge.send })).rejects.toMatchObject({
      failure: 'status',
    });
    await expect(searchKegLand('sour batch kids', { send: busy.send })).rejects.toMatchObject({
      failure: 'busy',
      retryAfter: 60,
    });
  });
});

describe("the product's picture", () => {
  const product: Product = { title: 'Sour Batch Kids', imageUrl: new URL(IMAGE_URL) };

  it('asks the CDN for one 800 wide, in a type sharp reads', async () => {
    const cdn = answering(200, { 'content-type': 'image/jpeg' }, Buffer.from([0xff, 0xd8, 0xff]));
    const image = await fetchProductImage(product, { send: cdn.send });

    expect(image).toEqual({ bytes: Buffer.from([0xff, 0xd8, 0xff]), contentType: 'image/jpeg' });
    expect(cdn.asked[0]?.url.href).toBe(`${IMAGE_URL}&width=800`);
    expect(cdn.asked[0]?.accept).toBe(IMAGE_TYPES.join(', '));
  });

  it("refuses something that isn't a picture", async () => {
    const cdn = answering(200, { 'content-type': 'image/svg+xml' }, '<svg/>');

    await expect(fetchProductImage(product, { send: cdn.send })).rejects.toMatchObject({
      failure: 'wrong-type',
    });
  });
});

describe("a KegLand beer's name in the library", () => {
  it.each([
    // The plan's table
    ['Fresh3 - Drop Bear Draught - Pseudo Lager - Fresh Wort Kit', 'Drop Bear Draught'],
    ['Fresh3 - Sour Batch Kids - Sour Ale (Fresh Wort Kit)', 'Sour Batch Kids'],
    ["Fresh3 - Scotty's Oatmeal Stout - (Fresh Wort Kit)", "Scotty's Oatmeal Stout"],
    ['Fresh3 - Lager Base Kit (Fresh Wort Kit) - 15L', 'Lager Base Kit'],
    ['BoJak Brewing - Calypso Hazy IPA - 20L A-type Keg', 'BoJak Brewing - Calypso Hazy IPA'],
    ['Black Rock Pilsner Blonde Beer Kit (1.7kg)', 'Black Rock Pilsner Blonde Beer Kit'],
    // More of KegLand's names (2026-12-04)
    ['Fresh3 - Harp On About It - Irish Dry Stout', 'Harp On About It'],
    ['Fresh3 - Into the JUNGLE - Hazy Pale Ale (Fresh Wort Kit)', 'Into the JUNGLE'],
    ['Fresh3 - NEIPA 2 Base Kit (Fresh Wort Kit) - 15L', 'NEIPA 2 Base Kit'],
    [
      'BoJaK Brewing - Sunray Haze Pacific Ale - 20L A-type Keg',
      'BoJaK Brewing - Sunray Haze Pacific Ale',
    ],
    ['KAIJU Krush! Tropical Pale Ale - 20L A-type Keg', 'KAIJU Krush! Tropical Pale Ale'],
    ['Moon Dog - Old Mate Pale Ale - 20L A-Type Keg', 'Moon Dog - Old Mate Pale Ale'],
    ['Black Rock Classic IPA Beer Kit (1.7kg)', 'Black Rock Classic IPA Beer Kit'],
    // Brackets that are part of the name stay
    ['Fresh3 - Pils (Czech Style) - Fresh Wort Kit', 'Pils (Czech Style)'],
  ])('%s is saved as %s', (title, name) => {
    expect(kegLandName(title)).toBe(name);
  });

  it('is cut at a word to fit in 40 characters, and empty when nothing is left', () => {
    expect(
      kegLandName('Brewery With A Long Name - An Even Longer Beer Name Than That - 20L A-type Keg')
    ).toBe('Brewery With A Long Name - An Even');
    expect(kegLandName('Fresh Wort Kit - 15L')).toBe('');
  });
});
