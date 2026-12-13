import { sourceText, type PictureSource } from '@chromeq/davbar-web/picture-source';
import { abvLine } from '@chromeq/davbar-web/text-lines';
import { afterEach, describe, expect, it } from 'vitest';

import {
  getBeerFile,
  getBeerLines,
  getTapLibrary,
  getTapStatus,
  NoLibraryError,
  postTapImage,
  postTapLibrary,
  TapError,
} from '../src/tap-client.ts';
import {
  closedTap,
  formOf,
  startFakeTap,
  tapReplies,
  type FakeTap,
  type Reply,
} from './fake-tap.ts';

const kegSource: PictureSource = {
  kind: 'keg',
  state: 'ready',
  line: 'Something’s brewing',
  date: '2026-11-30T01:00:00.000Z',
};

// A picture's bytes, each different from the next, to see they arrive in order.
const pictureBytes = (length: number) => Uint8Array.from({ length }, (_, index) => index % 251);

let fake: FakeTap | null = null;

const start = async (...args: Parameters<typeof startFakeTap>) => {
  fake = await startFakeTap(...args);

  return fake;
};

afterEach(async () => {
  await fake?.close();
  fake = null;
});

// The request's failure, which the test expects there to be.
const failureOf = async (request: Promise<unknown>) => {
  const error = await request.then(
    () => null,
    (failure: unknown) => failure
  );

  expect(error).toBeInstanceOf(TapError);

  return error as TapError;
};

describe('GET /status', () => {
  it('reads the layout, and how the picture was drawn, on a connection of its own', async () => {
    const { tap, received } = await start(
      tapReplies({ noLaser: true, source: sourceText(kegSource), updated: '2026-12-06T10:00:00Z' })
    );

    expect(await getTapStatus(tap)).toEqual({ noLaser: true, source: kegSource });
    expect(received).toHaveLength(1);
    expect(received[0]?.method).toBe('GET');
    expect(received[0]?.url.pathname).toBe('/status');
    expect(received[0]?.headers.connection).toBe('close');
  });

  it("takes a tap that doesn't say noLaser as the square, and a source it can't read as none", async () => {
    const { tap } = await start(() => ({ json: { image: { source: '{not json' } } }));

    expect(await getTapStatus(tap)).toEqual({ noLaser: false, source: null });
  });

  it('refuses an error, a redirect it never follows, and an answer that isn’t JSON', async () => {
    const answers = [
      { status: 500, json: { message: 'Oops' } },
      { status: 302, headers: { Location: '/elsewhere' }, body: '' },
      { body: 'Hello' },
    ];

    for (const answer of answers) {
      const { tap, received } = await start(() => answer);
      const error = await failureOf(getTapStatus(tap));

      expect(error.failure).toBe('refused');
      expect(error.step).toBe('status');
      expect(received.map((request) => request.url.pathname)).toEqual(['/status']);
      await fake?.close();
      fake = null;
    }
  });

  it('refuses an answer far bigger than any a tap gives', async () => {
    const { tap } = await start(() => ({ body: JSON.stringify({ padding: 'x'.repeat(70_000) }) }));
    const error = await failureOf(getTapStatus(tap));

    expect(error.failure).toBe('refused');
    expect(error.message).toBe("Tap 1's answer was over 65536 bytes.");
  });

  it('is unreachable when nothing answers at its address', async () => {
    const error = await failureOf(getTapStatus(await closedTap()));

    expect(error.failure).toBe('unreachable');
    expect(error.message).toMatch(/^Couldn't reach Tap 1 \(.*ECONNREFUSED.*\)\.$/);
  });

  it("is unreachable when the tap doesn't answer within the step's limit", async () => {
    const { tap } = await start(() => ({ hang: true }));
    const error = await failureOf(getTapStatus(tap, { limitMs: 100 }));

    expect(error.failure).toBe('unreachable');
    expect(error.message).toBe("Tap 1 didn't answer within 0.1s.");
  });

  it('stops when the deadline passes, and asks nothing once it has', async () => {
    const { tap, received } = await start(() => ({ hang: true }));
    const waiting = await failureOf(getTapStatus(tap, { signal: AbortSignal.timeout(100) }));

    expect(waiting.failure).toBe('timed-out');
    expect(received).toHaveLength(1);

    const passed = await failureOf(getTapStatus(tap, { signal: AbortSignal.abort() }));

    expect(passed.failure).toBe('timed-out');
    expect(received).toHaveLength(1);
  });
});

describe('POST /image', () => {
  it('sends the square whole, with how it was drawn', async () => {
    const { tap, received } = await start(tapReplies());
    const bytes = pictureBytes(80_000);

    await postTapImage(tap, bytes, kegSource);

    const [upload] = received;

    expect(upload?.method).toBe('POST');
    expect(upload?.url.pathname).toBe('/image');
    expect(upload?.url.searchParams.get('source')).toBe(sourceText(kegSource));
    expect(upload?.headers['content-type']).toBe('application/octet-stream');
    expect(upload?.headers['content-length']).toBe('80000');
    expect(upload?.headers['transfer-encoding']).toBeUndefined();
    expect(upload?.headers.connection).toBe('close');
    expect(new Uint8Array(upload?.body ?? [])).toEqual(bytes);
  });

  it('sends the whole screen, with no source when there is none', async () => {
    const { tap, received } = await start(tapReplies());

    await postTapImage(tap, pictureBytes(120_000), null);

    expect(received[0]?.url.search).toBe('');
    expect(received[0]?.body.length).toBe(120_000);
  });

  it("passes on the tap's message when it turns the picture down", async () => {
    const message = 'The image must be 80000 bytes, the square, or 120000, the whole screen.';
    const answers = [
      { status: 400, json: { success: false, message } },
      { status: 200, json: { success: false, message } },
    ];

    for (const answer of answers) {
      const { tap } = await start(() => answer);
      const error = await failureOf(postTapImage(tap, pictureBytes(80_000), null));

      expect(error.failure).toBe('refused');
      expect(error.step).toBe('image');
      expect(error.message).toBe(message);
      await fake?.close();
      fake = null;
    }
  });

  it("is unreachable when the tap doesn't confirm within the step's limit", async () => {
    const { tap } = await start(() => ({ hang: true }));
    const error = await failureOf(postTapImage(tap, pictureBytes(80_000), null, { limitMs: 100 }));

    expect(error.failure).toBe('unreachable');
    expect(error.step).toBe('image');
  });

  it('never sends a picture of the wrong size', async () => {
    const { tap, received } = await start(tapReplies());

    await expect(postTapImage(tap, pictureBytes(1_000), null)).rejects.toThrow(
      'A picture is 80,000 or 120,000 bytes, not 1000.'
    );
    expect(received).toHaveLength(0);
  });
});

describe('POST /library', () => {
  // A JPEG's start, then filler.
  const jpeg = (length: number, fill: number) =>
    Uint8Array.from({ length }, (_, index) => [0xff, 0xd8, 0xff][index] ?? fill);

  it('sends the picture and thumbnail in a form as the web app does, with its length', async () => {
    const { tap, received } = await start(tapReplies());
    const picture = jpeg(5_000, 1);
    const thumbnail = jpeg(1_000, 2);

    expect(await postTapLibrary(tap, picture, thumbnail)).toEqual({
      outcome: 'saved',
      id: '0a1b2c3d',
    });

    const [upload] = received;

    expect(upload?.method).toBe('POST');
    expect(upload?.url.pathname).toBe('/library');
    expect(upload?.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/);
    expect(upload?.headers['content-length']).toBe(String(upload?.body.length));
    expect(upload?.headers['transfer-encoding']).toBeUndefined();

    const form = await formOf(upload!);

    for (const [field, bytes] of [
      ['image', picture],
      ['thumbnail', thumbnail],
    ] as const) {
      const file = form.get(field) as File;

      expect(file.name).toBe(`${field}.jpg`);
      expect(file.type).toBe('image/jpeg');
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
    }
  });

  it("sends the beer's name with it, when it has one", async () => {
    const { tap, received } = await start(tapReplies());

    await postTapLibrary(tap, jpeg(100, 1), jpeg(50, 2), { name: 'Märzen & Co' });
    await postTapLibrary(tap, jpeg(100, 1), jpeg(50, 2));

    expect((await formOf(received[0]!)).get('name')).toBe('Märzen & Co');
    expect((await formOf(received[1]!)).has('name')).toBe(false);
  });

  it("sends the beer's lines, before the pictures, only when given", async () => {
    const { tap, received } = await start(tapReplies());
    const lines = JSON.stringify([abvLine(5.2)]);

    await postTapLibrary(tap, jpeg(100, 1), jpeg(50, 2), { name: 'Berlin Lager', lines });
    await postTapLibrary(tap, jpeg(100, 1), jpeg(50, 2), { lines: '[]' });
    await postTapLibrary(tap, jpeg(100, 1), jpeg(50, 2));

    const first = await formOf(received[0]!);

    expect(first.get('lines')).toBe(lines);
    expect([...first.keys()]).toEqual(['name', 'lines', 'image', 'thumbnail']);
    expect((await formOf(received[1]!)).get('lines')).toBe('[]');
    expect((await formOf(received[2]!)).has('lines')).toBe(false);
  });

  it.each<[string, Reply, unknown]>([
    [
      'already there',
      { json: { success: true, id: '0a1b2c3d', saved: false } },
      { outcome: 'already-saved', id: '0a1b2c3d' },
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
      { outcome: 'full', message: "This tap's library is full. Remove a beer first." },
    ],
    [
      'busy saving another',
      {
        status: 503,
        json: { success: false, message: 'Another beer is being saved. Try again in a moment.' },
      },
      { outcome: 'failed', message: 'Another beer is being saved. Try again in a moment.' },
    ],
    [
      'an error without JSON',
      { status: 500, body: '' },
      { outcome: 'failed', message: 'Tap 1 answered with status 500, and not with JSON.' },
    ],
  ])('reports what the tap says: %s', async (_case, reply, outcome) => {
    const { tap } = await start(tapReplies({ library: reply }));

    expect(await postTapLibrary(tap, jpeg(100, 1), jpeg(50, 2))).toEqual(outcome);
  });

  it("throws when the tap doesn't answer within the step's limit", async () => {
    const { tap } = await start(() => ({ hang: true }));
    const error = await failureOf(postTapLibrary(tap, jpeg(100, 1), jpeg(50, 2), { limitMs: 100 }));

    expect(error.failure).toBe('unreachable');
    expect(error.step).toBe('library');
  });
});

describe('GET /library', () => {
  const beers = [
    { id: '0a1b2c3d', name: 'Berlin Lager', lines: true, shownAt: '2026-12-03T10:00:00Z' },
    { id: '4e5f6a7b', name: null, lines: false, shownAt: null },
  ];

  it("reads the tap's beers, with their names and lines, and from firmware from before them", async () => {
    const { tap } = await start(() => ({
      json: { capacity: 30, count: 2, beers: [beers[0], { id: '4e5f6a7b', shownAt: null }] },
    }));

    expect(await getTapLibrary(tap)).toEqual({ tap, capacity: 30, beers });
  });

  it.each<[string, Reply, string]>([
    ['an error', { status: 500, json: {} }, 'Tap 1 answered GET /library with status 500.'],
    [
      'a broken list',
      { json: { capacity: 30, beers: [{ id: '../x' }] } },
      "Tap 1's library list couldn't be read.",
    ],
    ['not JSON', { body: '<html>' }, 'Tap 1 answered with status 200, and not with JSON.'],
  ])('refuses %s', async (_case, reply, message) => {
    const { tap } = await start(() => reply);
    const error = await failureOf(getTapLibrary(tap));

    expect(error).toMatchObject({ failure: 'refused', step: 'list', message });
    expect(error).not.toBeInstanceOf(NoLibraryError);
  });

  it('says a tap has no library when it answers 404, as firmware from before it does', async () => {
    const { tap } = await start(() => ({ status: 404, json: {} }));
    const error = await failureOf(getTapLibrary(tap));

    expect(error).toBeInstanceOf(NoLibraryError);
    expect(error).toBeInstanceOf(TapError);
    expect(error).toMatchObject({
      failure: 'refused',
      step: 'list',
      message: 'Tap 1 answered GET /library with status 404.',
    });
  });

  it("is unreachable when the tap doesn't answer within the step's limit", async () => {
    const { tap } = await start(() => ({ hang: true }));
    const error = await failureOf(getTapLibrary(tap, { limitMs: 100 }));

    expect(error).toMatchObject({ failure: 'unreachable', step: 'list' });
  });
});

describe("a beer's picture and thumbnail", () => {
  it('come from the library as the tap keeps them', async () => {
    const picture = pictureBytes(70 * 1024);
    const { tap, received } = await start((request) =>
      request.url.pathname === '/library/0a1b2c3d.jpg'
        ? { bytes: picture, headers: { 'Content-Type': 'image/jpeg' } }
        : { bytes: pictureBytes(500), headers: { 'Content-Type': 'image/jpeg' } }
    );

    expect(new Uint8Array(await getBeerFile(tap, '0a1b2c3d', 'picture'))).toEqual(picture);
    expect(await getBeerFile(tap, '0a1b2c3d', 'thumbnail')).toHaveLength(500);
    expect(received.map((request) => `${request.method} ${request.url.pathname}`)).toEqual([
      'GET /library/0a1b2c3d.jpg',
      'GET /library/0a1b2c3d.thumb.jpg',
    ]);
  });

  it('are refused when missing or bigger than any the tap keeps', async () => {
    const { tap } = await start((request) =>
      request.url.pathname === '/library/0a1b2c3d.jpg'
        ? { status: 404, json: { success: false } }
        : { bytes: pictureBytes(70 * 1024 + 1) }
    );

    expect(await failureOf(getBeerFile(tap, '0a1b2c3d', 'picture'))).toMatchObject({
      failure: 'refused',
      step: 'file',
      message: 'Tap 1 answered GET /library/0a1b2c3d.jpg with status 404.',
    });
    expect(await failureOf(getBeerFile(tap, '0a1b2c3d', 'thumbnail'))).toMatchObject({
      failure: 'refused',
      message: "Tap 1's answer was over 71680 bytes.",
    });
  });

  it('are only asked for by a real ID', async () => {
    const { tap, received } = await start(() => ({}));

    await expect(getBeerFile(tap, '../status', 'picture')).rejects.toThrow(
      'A beer\'s ID is 8 hexadecimal digits, not "../status".'
    );
    expect(received).toHaveLength(0);
  });
});

describe("a beer's lines", () => {
  const lines = [{ ...abvLine(5.2), y: 0.5 }, abvLine(4)];

  it('come from the library, leaving out any that break the rules', async () => {
    const { tap, received } = await start(() => ({
      json: [lines[0], { text: 'Too big', size: 500 }, lines[1]],
    }));

    expect(await getBeerLines(tap, '0a1b2c3d')).toEqual(lines);
    expect(received.map((request) => `${request.method} ${request.url.pathname}`)).toEqual([
      'GET /library/0a1b2c3d.lines',
    ]);
  });

  it.each<[string, Reply, string]>([
    [
      'an error',
      { status: 500, json: {} },
      'Tap 1 answered GET /library/0a1b2c3d.lines with status 500.',
    ],
    // Its library said it has lines, so they've gone missing.
    [
      'none there',
      { status: 404, json: { success: false } },
      'Tap 1 answered GET /library/0a1b2c3d.lines with status 404.',
    ],
    ['not a list', { json: { lines: [] } }, "Tap 1's lines for 0a1b2c3d couldn't be read."],
    ['not JSON', { body: '[{' }, "Tap 1's lines for 0a1b2c3d couldn't be read."],
    ['over 4 KiB', { json: ['x'.repeat(4096)] }, "Tap 1's answer was over 4096 bytes."],
  ])('are refused for %s', async (_case, reply, message) => {
    const { tap } = await start(() => reply);

    expect(await failureOf(getBeerLines(tap, '0a1b2c3d'))).toMatchObject({
      failure: 'refused',
      step: 'lines',
      message,
    });
  });

  it('are only asked for by a real ID', async () => {
    const { tap, received } = await start(() => ({}));

    await expect(getBeerLines(tap, '../status')).rejects.toThrow(
      'A beer\'s ID is 8 hexadecimal digits, not "../status".'
    );
    expect(received).toHaveLength(0);
  });
});
