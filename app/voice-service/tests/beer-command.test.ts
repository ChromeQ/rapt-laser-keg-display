import fs from 'node:fs';
import type { IncomingHttpHeaders } from 'node:http';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';

import { abvLine, type TextLine } from '@chromeq/davbar-web/text-lines';
import { afterEach, describe, expect, it } from 'vitest';

import { beerBytes, composeImage, decodeImage, libraryPictures } from '../src/beer-picture.ts';
import { showBeer, type BeerCommand } from '../src/commands.ts';
import type { Send } from '../src/safe-fetch.ts';
import type { Tap } from '../src/taps.ts';
import {
  closedTap,
  formOf,
  startFakeTap,
  tapReplies,
  type FakeTap,
  type Received,
  type Reply,
} from './fake-tap.ts';
import { libraryTap } from './library-tap.ts';

// KegLand's real answer for "sour batch kids", trimmed, and a made-up picture
// standing in for its product photo.
const searchAnswer = fs.readFileSync(
  new URL('fixtures/kegland-suggest-sour-batch-kids.json', import.meta.url)
);
const beerPng = fs.readFileSync(new URL('fixtures/beer.png', import.meta.url));

const TITLE = 'Fresh3 - Sour Batch Kids - Sour Ale (Fresh Wort Kit)';
const lines = { empty: ['Gone too soon'], ready: ['Coming soon'] };

type Answered = { status?: number; headers?: IncomingHttpHeaders; body?: Buffer | string };

const SEARCH: Answered = { headers: { 'content-type': 'application/json' }, body: searchAnswer };
const PICTURE: Answered = { headers: { 'content-type': 'image/png' }, body: beerPng };

// KegLand without the internet: its search, and its picture on the CDN.
const kegLand = ({ search = SEARCH, picture = PICTURE } = {}) => {
  const asked: URL[] = [];
  const send: Send = async (url) => {
    asked.push(new URL(url));
    const {
      status = 200,
      headers = {},
      body = '',
    } = url.hostname === 'kegland.com.au' ? search : picture;

    return { status, headers, body: Readable.from([Buffer.from(body)]) };
  };

  return { send, asked };
};

let fake: FakeTap | null = null;
let others: FakeTap[] = [];

const start = async (reply: (request: Received) => Reply = tapReplies()) => {
  fake = await startFakeTap(reply);

  return fake;
};

// Another tap, whose library is asked too.
const startOther = async (reply: (request: Received) => Reply) => {
  const other = await startFakeTap(reply, { deviceId: 'tap2', deviceName: 'Tap 2' });

  others.push(other);

  return other;
};

afterEach(async () => {
  await Promise.all([fake, ...others].map((each) => each?.close()));
  fake = null;
  others = [];
});

// The beer for the tap, with every tap's library asked: this tap's unless
// others are given.
const sourBatchKids = (tap: Tap, abv: string | null = null, taps = [tap]): BeerCommand => ({
  action: 'beer',
  tap,
  source: 'kegland',
  query: 'sour batch kids',
  abv,
  taps,
});

// The beer's picture as composed for the square, and its ID once in a library.
const COMPOSED = composeImage(await decodeImage(beerPng), false);
const BEER_ID = zlib
  .crc32((await libraryPictures(COMPOSED.square)).picture)
  .toString(16)
  .padStart(8, '0');
const SOUR_LINE: TextLine = {
  text: 'Sour!',
  align: 'left',
  y: 0,
  size: 60,
  font: 'Permanent Marker',
  bold: false,
  colour: 'red',
  outline: 'white',
  thickness: 'normal',
};

// What the tap was sent: POST /image or POST /library.
const requestFor = (tap: FakeTap, path: string) =>
  tap.received.find((request) => request.method === 'POST' && request.url.pathname === path);

// The library's picture as the tap got it.
const libraryPicture = async (request: Received | undefined) =>
  new Uint8Array(await ((await formOf(request!)).get('image') as File).arrayBuffer());

describe('the beer command', () => {
  it('finds the beer, sends its picture, saves it to the library, and says so', async () => {
    const tap = await start();
    const kegland = kegLand();
    const result = await showBeer(sourBatchKids(tap.tap), { lines, send: kegland.send });

    expect(result.answer).toEqual({
      ok: true,
      speech: `Sent ${TITLE} to Tap 1, and saved it to its library as Sour Batch Kids.`,
      tap: 'tap1',
      display: 'sent',
      product: { title: TITLE },
      library: { outcome: 'saved' },
    });
    expect(kegland.asked.map((url) => url.hostname)).toEqual(['kegland.com.au', 'cdn.shopify.com']);
    expect(kegland.asked[1]?.searchParams.get('width')).toBe('800');
    // Its library is asked whether it has the beer already, with lines: this one
    // has no library (404), so it's left out.
    expect(tap.received.map((request) => `${request.method} ${request.url.pathname}`)).toEqual([
      'GET /status',
      'GET /library',
      'POST /image',
      'POST /library',
    ]);

    // The picture goes as composed, with the beer's ID as its source, as from the
    // web app: its library JPEG's CRC-32, worked out here by zlib.
    const upload = requestFor(tap, '/image');

    expect(JSON.parse(upload?.url.searchParams.get('source') ?? 'null')).toEqual({
      kind: 'beer',
      id: BEER_ID,
    });
    expect(new Uint8Array(upload?.body ?? [])).toEqual(result.picture?.bytes);
    expect(upload?.body.length).toBe(80_000);
    // The library gets the composed square, before the six colours, named
    // without KegLand's extras.
    expect(await libraryPicture(requestFor(tap, '/library'))).toEqual(
      new Uint8Array((await libraryPictures(result.picture!.square)).picture)
    );
    expect((await formOf(requestFor(tap, '/library')!)).get('name')).toBe('Sour Batch Kids');
    expect((await formOf(requestFor(tap, '/library')!)).get('lines')).toBe('[]');
  });

  it('sends the whole screen to a tap with no laser on purpose, and saves its middle square', async () => {
    const tap = await start(tapReplies({ noLaser: true }));
    const result = await showBeer(sourBatchKids(tap.tap), { lines, send: kegLand().send });

    expect(result.answer.ok).toBe(true);
    expect(requestFor(tap, '/image')?.body.length).toBe(120_000);
    expect(result.picture?.square).toEqual(
      result.picture?.whole?.subarray(100 * 400 * 4, 500 * 400 * 4)
    );
    expect(await libraryPicture(requestFor(tap, '/library'))).toEqual(
      new Uint8Array((await libraryPictures(result.picture!.square)).picture)
    );
  });

  it('makes the same library picture each time, so the tap finds it already saved', async () => {
    const pictures: Uint8Array[] = [];

    for (const library of [undefined, { json: { success: true, id: '0a1b2c3d', saved: false } }]) {
      const tap = await start(tapReplies({ library }));
      await showBeer(sourBatchKids(tap.tap), { lines, send: kegLand().send });
      pictures.push(await libraryPicture(requestFor(tap, '/library')));
      await tap.close();
      fake = null;
    }

    expect(pictures[1]).toEqual(pictures[0]);
  });
});

describe("the beer command's library save", () => {
  it.each<[string, Reply, string, unknown]>([
    [
      'already there',
      { json: { success: true, id: '0a1b2c3d', saved: false } },
      `Sent ${TITLE} to Tap 1. It was already in its library as Sour Batch Kids.`,
      { outcome: 'already-saved' },
    ],
    [
      'full',
      {
        status: 409,
        json: {
          success: false,
          full: true,
          message: "This tap's library is full. Remove a beer first.",
        },
      },
      `Sent ${TITLE} to Tap 1, but its library is full, so it wasn't saved.`,
      { outcome: 'full', message: "This tap's library is full. Remove a beer first." },
    ],
    [
      'turned down',
      {
        status: 503,
        json: { success: false, message: 'Another beer is being saved. Try again in a moment.' },
      },
      `Sent ${TITLE} to Tap 1, but it wasn't saved to its library: another beer is being saved. Try again in a moment.`,
      { outcome: 'failed', message: 'Another beer is being saved. Try again in a moment.' },
    ],
  ])('is a success with what became of it: %s', async (_case, library, speech, outcome) => {
    const tap = await start(tapReplies({ library }));
    const result = await showBeer(sourBatchKids(tap.tap), { lines, send: kegLand().send });

    expect(result.answer).toMatchObject({ ok: true, speech, library: outcome });
  });

  it.each<[string, string | null, string]>([
    ['its own name, kept', 'Sour Kids', 'Sour Kids'],
    ['the name sent, as its copy had none', null, 'Sour Batch Kids'],
  ])('says the name it was already in its library as: %s', async (_case, name, knownAs) => {
    const tap = await start(
      libraryTap([{ id: BEER_ID, name, shownAt: '2026-12-01T10:00:00Z' }], {
        library: { json: { success: true, id: BEER_ID, saved: false } },
      })
    );
    // Another tap's name for it isn't the one this tap's library knows it by.
    const other = await startOther(
      libraryTap([{ id: BEER_ID, name: 'Willy Wonka Sour', shownAt: '2026-12-02T10:00:00Z' }])
    );
    const result = await showBeer(sourBatchKids(tap.tap, null, [tap.tap, other.tap]), {
      lines,
      send: kegLand().send,
    });

    expect(result.answer).toMatchObject({
      ok: true,
      speech: `Sent ${TITLE} to Tap 1. It was already in its library as ${knownAs}.`,
      library: { outcome: 'already-saved' },
    });
  });

  it("doesn't say the library's name when it's KegLand's title", async () => {
    const answer = JSON.parse(searchAnswer.toString()) as {
      resources: { results: { products: { title: string }[] } };
    };
    answer.resources.results.products[0]!.title = 'Sour Batch Kids';
    const tap = await start();
    const result = await showBeer(sourBatchKids(tap.tap), {
      lines,
      send: kegLand({ search: { ...SEARCH, body: JSON.stringify(answer) } }).send,
    });

    expect(result.answer).toMatchObject({
      ok: true,
      speech: 'Sent Sour Batch Kids to Tap 1, and saved it to its library.',
      library: { outcome: 'saved' },
    });
    expect((await formOf(requestFor(tap, '/library')!)).get('name')).toBe('Sour Batch Kids');
  });

  it('is still a success when the deadline passes while saving', async () => {
    const deadline = new AbortController();
    const replies = tapReplies();
    const tap = await start((request) => {
      if (request.url.pathname !== '/library' || request.method !== 'POST') {
        return replies(request);
      }

      deadline.abort();

      return { hang: true };
    });
    const result = await showBeer(sourBatchKids(tap.tap), {
      lines,
      send: kegLand().send,
      signal: deadline.signal,
    });

    expect(result.answer).toMatchObject({
      ok: true,
      speech: `Sent ${TITLE} to Tap 1, but it wasn't saved to its library: it ran out of time.`,
      library: { outcome: 'failed', message: 'it ran out of time' },
    });
    expect(result.failure).toBe('Library: it ran out of time');
  });
});

describe('the beer command, when nothing is sent', () => {
  it.each<[string, { search?: Answered; picture?: Answered }, string, string]>([
    [
      'KegLand finds nothing',
      { search: { ...SEARCH, body: '{"resources":{"results":{"products":[]}}}' } },
      'beer_not_found',
      'KegLand found no beer called "sour batch kids", so nothing was sent to Tap 1.',
    ],
    [
      'KegLand is busy',
      { search: { status: 429, headers: { 'retry-after': '60' } } },
      'source_busy',
      'KegLand is busy just now, so nothing was sent to Tap 1. Try again in a minute.',
    ],
    [
      "KegLand's search fails",
      {
        search: { status: 403, headers: { 'content-type': 'text/html' }, body: '<!DOCTYPE html>' },
      },
      'source_failed',
      "KegLand's search didn't work, so nothing was sent to Tap 1.",
    ],
    [
      "the picture doesn't come",
      { picture: { status: 404 } },
      'source_failed',
      `KegLand's picture of ${TITLE} didn't come through, so nothing was sent to Tap 1.`,
    ],
    [
      "the picture can't be read",
      { picture: { headers: { 'content-type': 'image/jpeg' }, body: 'not a picture' } },
      'source_failed',
      `KegLand's picture of ${TITLE} couldn't be read, so nothing was sent to Tap 1.`,
    ],
  ])('says so when %s, and leaves the tap alone', async (_case, kegland, code, speech) => {
    const tap = await start();
    const result = await showBeer(sourBatchKids(tap.tap), { lines, send: kegLand(kegland).send });

    expect(result.answer).toEqual({ ok: false, code, speech });
    expect(tap.received).toHaveLength(0);
  });

  it('asks nothing once the deadline has passed', async () => {
    const tap = await start();
    const kegland = kegLand();
    const result = await showBeer(sourBatchKids(tap.tap), {
      lines,
      send: kegland.send,
      signal: AbortSignal.abort(),
    });

    expect(result.answer).toEqual({
      ok: false,
      code: 'timed_out',
      speech: 'That took too long, so nothing was sent to Tap 1.',
    });
    expect(kegland.asked).toHaveLength(0);
    expect(tap.received).toHaveLength(0);
  });

  it("says nothing was sent when the tap doesn't answer", async () => {
    const result = await showBeer(sourBatchKids(await closedTap()), {
      lines,
      send: kegLand().send,
    });

    expect(result.answer).toEqual({
      ok: false,
      code: 'tap_unreachable',
      speech: "Tap 1 didn't answer, so nothing was sent.",
    });
    expect(result.product?.title).toBe(TITLE);
  });
});

describe('the beer command, with lines', () => {
  const linesSaved = async (tap: FakeTap) =>
    JSON.parse((await formOf(requestFor(tap, '/library')!)).get('lines') as string) as unknown;
  const kept = { id: BEER_ID, name: 'Sour Batch Kids', shownAt: '2026-12-01T10:00:00Z' };

  it("comes with the lines it was last shown with, from any tap's library", async () => {
    const tap = await start();
    const other = await startOther(libraryTap([{ ...kept, lines: [SOUR_LINE, abvLine(4.2)] }]));
    const result = await showBeer(sourBatchKids(tap.tap, null, [tap.tap, other.tap]), {
      lines,
      send: kegLand().send,
    });

    expect(result.answer).toMatchObject({
      ok: true,
      speech: `Sent ${TITLE}, 4.2% ABV, to Tap 1, and saved it to its library as Sour Batch Kids.`,
    });
    expect(other.received.map((request) => request.url.pathname)).toEqual([
      '/library',
      `/library/${BEER_ID}.lines`,
    ]);
    expect(new Uint8Array(requestFor(tap, '/image')!.body)).toEqual(
      beerBytes(COMPOSED, [SOUR_LINE, abvLine(4.2)])
    );
    expect(await linesSaved(tap)).toEqual([SOUR_LINE, abvLine(4.2)]);
  });

  it('has the ABV said put in its ABV line', async () => {
    const tap = await start(libraryTap([{ ...kept, lines: [SOUR_LINE, abvLine(4.2)] }]));
    const result = await showBeer(sourBatchKids(tap.tap, '5'), { lines, send: kegLand().send });

    expect(result.answer).toMatchObject({
      ok: true,
      speech: `Sent ${TITLE}, 5.0% ABV, to Tap 1, and saved it to its library as Sour Batch Kids.`,
    });
    expect(await linesSaved(tap)).toEqual([SOUR_LINE, abvLine(5)]);
  });

  it('gets an ABV line for the ABV said when it was never in a library', async () => {
    const tap = await start();
    const result = await showBeer(sourBatchKids(tap.tap, 'five point two percent'), {
      lines,
      send: kegLand().send,
    });

    expect(result.answer).toMatchObject({
      ok: true,
      speech: `Sent ${TITLE}, 5.2% ABV, to Tap 1, and saved it to its library as Sour Batch Kids.`,
    });
    expect(await linesSaved(tap)).toEqual([abvLine(5.2)]);
  });

  it("asks nothing of KegLand or the tap when the ABV said can't be read", async () => {
    const tap = await start();
    const kegland = kegLand();
    const result = await showBeer(sourBatchKids(tap.tap, '52%'), { lines, send: kegland.send });

    expect(result.answer).toEqual({
      ok: false,
      code: 'abv_not_understood',
      speech: "I couldn't make an ABV of 52%, so nothing was sent to Tap 1.",
    });
    expect(kegland.asked).toHaveLength(0);
    expect(tap.received).toHaveLength(0);
  });

  it("sends nothing when the tap's own library doesn't answer, as saving would replace the lines it keeps", async () => {
    const tap = await start((request) =>
      request.method === 'GET' && request.url.pathname === '/library'
        ? { status: 500, json: {} }
        : tapReplies()(request)
    );
    const other = await startOther(libraryTap([{ ...kept, lines: [SOUR_LINE] }]));
    const result = await showBeer(sourBatchKids(tap.tap, '5.2', [tap.tap, other.tap]), {
      lines,
      send: kegLand().send,
    });

    expect(result.answer).toEqual({
      ok: false,
      code: 'tap_refused',
      speech: 'Tap 1 answered with an error, so nothing was sent.',
    });
    expect(result.failure).toBe('Tap 1 answered GET /library with status 500.');
    expect(tap.received.map((request) => `${request.method} ${request.url.pathname}`)).toEqual([
      'GET /status',
      'GET /library',
    ]);
  });

  it("leaves out another tap that doesn't answer", async () => {
    const tap = await start(libraryTap([{ ...kept, lines: [SOUR_LINE] }]));
    const gone = await startFakeTap(() => ({}), { deviceId: 'tap2', deviceName: 'Tap 2' });

    await gone.close();

    const result = await showBeer(sourBatchKids(tap.tap, null, [tap.tap, gone.tap]), {
      lines,
      send: kegLand().send,
    });

    expect(result.answer).toMatchObject({ ok: true });
    expect(await linesSaved(tap)).toEqual([SOUR_LINE]);
  });

  it('asks the tap for its library even when it is left out of the taps', async () => {
    const tap = await start(libraryTap([{ ...kept, lines: [SOUR_LINE] }]));
    const result = await showBeer(sourBatchKids(tap.tap, null, []), {
      lines,
      send: kegLand().send,
    });

    expect(result.answer).toMatchObject({ ok: true });
    expect(await linesSaved(tap)).toEqual([SOUR_LINE]);
  });

  it("sends nothing when its lines can't be fetched", async () => {
    const tap = await start(
      libraryTap([{ ...kept, lines: [SOUR_LINE] }], { linesReply: { status: 500, json: {} } })
    );
    const result = await showBeer(sourBatchKids(tap.tap), { lines, send: kegLand().send });

    expect(result.answer).toEqual({
      ok: false,
      code: 'library_unreachable',
      speech: `The lines of text kept with ${TITLE} couldn't be fetched, so nothing was sent to Tap 1.`,
    });
    expect(requestFor(tap, '/image')).toBeUndefined();
  });
});
