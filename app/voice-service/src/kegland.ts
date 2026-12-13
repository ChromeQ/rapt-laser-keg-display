// A beer from KegLand's website, by name: its search (the one the site's own
// search box uses, /search/suggest.json), then the top product's picture from
// Shopify's CDN, both through safe-fetch.
//
// KegLand's robots.txt allows the search. Its agents.md asks server-to-server
// agents to sign their requests (Web Bot Auth), which this doesn't: it makes
// one search per voice command and says what it is (USER_AGENT), and if KegLand
// turns it away, the beer command says so and keg states still work
// (docs/plans/2026-12-voice-service.md).
import { fitName, nameProblem, tidyName } from '@chromeq/davbar-web/library';

import { checkUrl, FetchError, safeFetch, type Send } from './safe-fetch.ts';

export const SEARCH_URL = 'https://kegland.com.au/search/suggest.json';

// Each step's own limits (docs/plans/2026-12-voice-service.md, Deadline, and
// Fetching from KegLand safely). An answer is about 13 KiB for 5 products.
export const SEARCH_LIMITS = { ms: 8_000, bytes: 256 * 1024 };
export const IMAGE_LIMITS = { ms: 12_000, bytes: 8 * 1024 * 1024 };

const RESULTS = 5;

// The picture is drawn into a 400 x 400 square, so the CDN is asked for one
// 800 wide, not the original (2048 x 2048, 460 KB for Sour Batch Kids; 800
// wide, 187 KB).
export const IMAGE_WIDTH = 800;

export const IMAGE_TYPES = ['image/webp', 'image/jpeg', 'image/png'];

// The most of a product's title that's said.
const MAX_TITLE_LENGTH = 120;

export type Product = { title: string; imageUrl: URL };

export type KegLandOptions = {
  // The request's deadline.
  signal?: AbortSignal;
  // For the tests: sends without the internet.
  send?: Send;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const searchUrl = (query: string) => {
  const url = new URL(SEARCH_URL);

  url.searchParams.set('q', query);
  url.searchParams.set('resources[type]', 'product');
  url.searchParams.set('resources[limit]', String(RESULTS));

  return url;
};

// A title as it's said: on one line, and not too long.
const tidyTitle = (title: string) => {
  const line = title.replace(/[\p{Cc}\s]+/gu, ' ').trim();

  return line.length > MAX_TITLE_LENGTH ? `${line.slice(0, MAX_TITLE_LENGTH - 1)}…` : line;
};

// The top product with a picture, or null if there's none. Its picture must be
// one safe-fetch allows: a top product with a picture elsewhere is refused
// rather than passed over for the next, which would show the wrong beer.
export const readSearch = (answer: unknown): Product | null => {
  const results = isObject(answer) && isObject(answer.resources) ? answer.resources.results : null;
  const products = isObject(results) ? results.products : null;

  if (!Array.isArray(products)) {
    throw new FetchError('wrong-type', "KegLand's answer wasn't a search result.");
  }

  for (const product of products) {
    if (!isObject(product) || typeof product.title !== 'string' || !product.title.trim()) {
      continue;
    }

    const featured = isObject(product.featured_image) ? product.featured_image.url : null;
    const image = typeof product.image === 'string' && product.image ? product.image : featured;

    if (typeof image !== 'string' || !image) {
      continue;
    }

    let imageUrl: URL;

    try {
      // Shopify sometimes gives //cdn.shopify.com/..., without https:
      imageUrl = new URL(image, 'https://kegland.com.au/');
    } catch {
      throw new FetchError('refused', "The top product's picture isn't a URL.");
    }

    const refusal = checkUrl(imageUrl);

    if (refusal) {
      throw new FetchError('refused', `The top product's picture isn't allowed: ${refusal}.`);
    }

    return { title: tidyTitle(product.title), imageUrl };
  }

  return null;
};

// The top product with a picture for the query, or null if there's none.
export const searchKegLand = async (query: string, options: KegLandOptions = {}) => {
  const { body } = await safeFetch(searchUrl(query), {
    accept: ['application/json'],
    maxBytes: SEARCH_LIMITS.bytes,
    limitMs: SEARCH_LIMITS.ms,
    signal: options.signal,
    send: options.send,
  });
  let answer: unknown;

  try {
    answer = JSON.parse(body.toString('utf8'));
  } catch {
    throw new FetchError('wrong-type', "KegLand's answer wasn't JSON.");
  }

  return readSearch(answer);
};

// The product's picture, as it came: its bytes and type. sharp decodes it
// (step 6).
export const fetchProductImage = async (product: Product, options: KegLandOptions = {}) => {
  const url = new URL(product.imageUrl);

  url.searchParams.set('width', String(IMAGE_WIDTH));

  const { body, contentType } = await safeFetch(url, {
    accept: IMAGE_TYPES,
    maxBytes: IMAGE_LIMITS.bytes,
    limitMs: IMAGE_LIMITS.ms,
    signal: options.signal,
    send: options.send,
  });

  return { bytes: body, contentType };
};

// A part of a product's title that's about the product rather than the beer: a
// size or packaging ("15L", "1.7kg", "20L A-type Keg"), or what kind of kit it
// is.
const isProductPart = (part: string) =>
  /^\d+(\.\d+)?\s*(l|ml|kg|g)\b/i.test(part) ||
  /\b[a-z]-type keg$/i.test(part) ||
  /^(fresh wort kit|all grain recipe kit)$/i.test(part);

// The beer's name in a product's title, as it's saved to the library
// (docs/plans/2026-12-library-names.md, Trimming KegLand's names): the title
// split at " - ", the parts about the product dropped, whether a part of their
// own or in brackets, and then for a Fresh3 kit, the part after "Fresh3", or
// otherwise the parts left, joined again. Cut at a word to fit; "" if nothing's
// left.
export const kegLandName = (title: string) => {
  const parts = title
    .split(/\s[-–]\s/)
    .map((part) =>
      part
        .replace(/\(([^()]*)\)/g, (bracket, inside: string) =>
          isProductPart(inside.trim()) ? '' : bracket
        )
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((part) => part && !isProductPart(part));
  const fresh3 = parts.length > 1 && parts[0]?.toLowerCase() === 'fresh3';
  const name = fitName(tidyName(fresh3 ? (parts[1] ?? '') : parts.join(' - ')));

  return nameProblem(name) ? '' : name;
};
