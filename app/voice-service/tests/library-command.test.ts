import { abvLine, type TextLine } from '@chromeq/davbar-web/text-lines';
import { afterEach, describe, expect, it } from 'vitest';

import { composeBeer, decodeImage } from '../src/beer-picture.ts';
import { showLibraryBeer, type LibraryCommand } from '../src/commands.ts';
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
import { libraryTap, PICTURE, THUMBNAIL } from './library-tap.ts';

const lines = { empty: ['Gone too soon'], ready: ['Coming soon'] };

const BERLIN = { id: 'b0b0b0b0', name: 'Berlin Lager', shownAt: '2026-12-01T10:00:00Z' };
const MOON_DOG = { id: 'd0d0d0d0', name: 'Moon Dog Lager', shownAt: '2026-12-02T10:00:00Z' };

// Lines of text kept with a beer.
const NAME_LINE: TextLine = {
  text: 'Berlin',
  align: 'centre',
  y: 0,
  size: 48,
  font: 'Roboto',
  bold: true,
  colour: 'white',
  outline: 'black',
  thickness: 'normal',
};
const ABV_LINE = abvLine(4.8);

let fakes: FakeTap[] = [];

const start = async (...replies: Array<(request: Received) => Reply>) => {
  fakes = await Promise.all(
    replies.map((reply, index) =>
      startFakeTap(reply, { deviceId: `tap${index + 1}`, deviceName: `Tap ${index + 1}` })
    )
  );

  return fakes;
};

afterEach(async () => {
  await Promise.all(fakes.map((fake) => fake.close()));
  fakes = [];
});

const ask = (
  query: string,
  taps: Tap[],
  tap = taps[0]!,
  abv: string | null = null
): LibraryCommand => ({ action: 'library', tap, query, abv, taps });

const asked = (fake: FakeTap) =>
  fake.received.map((request) => `${request.method} ${request.url.pathname}`);

const formFrom = (fake: FakeTap) =>
  formOf(
    fake.received.find(
      (request) => request.url.pathname === '/library' && request.method === 'POST'
    )!
  );

const bytesOf = async (file: FormDataEntryValue | null) =>
  Buffer.from(await (file as File).arrayBuffer());

describe('a beer from the library', () => {
  it("is found on another tap, sent, and saved with the library's own JPEG and its name", async () => {
    const [one, two, three] = await start(libraryTap([]), libraryTap([BERLIN]), libraryTap([]));
    const result = await showLibraryBeer(ask('berlin lager', [one!.tap, two!.tap, three!.tap]), {
      lines,
    });

    expect(result.answer).toEqual({
      ok: true,
      speech: 'Sent Berlin Lager to Tap 1, and saved it to its library.',
      tap: 'tap1',
      display: 'sent',
      product: { title: 'Berlin Lager' },
      library: { outcome: 'saved' },
    });
    expect(asked(one!)).toEqual(['GET /library', 'GET /status', 'POST /image', 'POST /library']);
    expect(asked(two!)).toEqual([
      'GET /library',
      'GET /library/b0b0b0b0.jpg',
      'GET /library/b0b0b0b0.thumb.jpg',
    ]);
    expect(asked(three!)).toEqual(['GET /library']);

    // The picture as composed for the square, with the beer's ID as its source.
    const upload = one!.received.find((request) => request.url.pathname === '/image');

    expect(upload?.body.length).toBe(80_000);
    expect(JSON.parse(upload?.url.searchParams.get('source') ?? 'null')).toEqual({
      kind: 'beer',
      id: BERLIN.id,
    });

    // The same JPEG and thumbnail, so the same ID, with the name.
    const form = await formFrom(one!);

    expect(await bytesOf(form.get('image'))).toEqual(PICTURE);
    expect(await bytesOf(form.get('thumbnail'))).toEqual(THUMBNAIL);
    expect(form.get('name')).toBe('Berlin Lager');
    // With no lines, as it was shown with none.
    expect(form.get('lines')).toBe('[]');
  });

  it('comes from the asked-for tap when it has it, and is already in its library', async () => {
    const [one, two] = await start(
      libraryTap([BERLIN], { library: { json: { success: true, id: BERLIN.id, saved: false } } }),
      libraryTap([BERLIN])
    );
    const result = await showLibraryBeer(ask('Berlin Lager.', [two!.tap, one!.tap], one!.tap), {
      lines,
    });

    expect(result.answer).toMatchObject({
      ok: true,
      speech: 'Sent Berlin Lager to Tap 1. It was already in its library.',
      library: { outcome: 'already-saved' },
    });
    expect(asked(one!)).toContain('GET /library/b0b0b0b0.jpg');
    expect(asked(two!)).toEqual(['GET /library']);
  });

  it("comes from another tap when the first can't give its picture", async () => {
    const [one, two] = await start(libraryTap([BERLIN], { files: false }), libraryTap([BERLIN]));
    const result = await showLibraryBeer(ask('berlin lager', [one!.tap, two!.tap]), { lines });

    expect(result.answer.ok).toBe(true);
    expect(asked(one!)).toContain('GET /library/b0b0b0b0.jpg');
    expect(asked(two!)).toContain('GET /library/b0b0b0b0.thumb.jpg');
  });

  it("leaves out a tap that doesn't answer", async () => {
    const [one, two] = await start(libraryTap([]), libraryTap([BERLIN]));
    const result = await showLibraryBeer(
      ask('berlin lager', [one!.tap, two!.tap, await closedTap()]),
      { lines }
    );

    expect(result.answer.ok).toBe(true);
    expect(result.libraries.map((library) => library.tap.deviceId)).toEqual(['tap1', 'tap2']);
  });

  it('is sent to a tap with no library (404), which has no lines to lose', async () => {
    const [one, two] = await start(tapReplies(), libraryTap([{ ...BERLIN, lines: [ABV_LINE] }]));
    const result = await showLibraryBeer(ask('berlin lager', [one!.tap, two!.tap]), { lines });

    expect(result.answer.ok).toBe(true);
    expect(result.libraries.map((library) => library.tap.deviceId)).toEqual(['tap2']);
    expect(asked(one!)).toContain('POST /image');
  });

  it('is sent as the whole screen to a tap with no laser on purpose, and saved the same', async () => {
    const [one] = await start(libraryTap([BERLIN], { noLaser: true }));
    const result = await showLibraryBeer(ask('berlin lager', [one!.tap]), { lines });

    expect(result.answer.ok).toBe(true);
    expect(one!.received.find((request) => request.url.pathname === '/image')?.body.length).toBe(
      120_000
    );
    expect(await bytesOf((await formFrom(one!)).get('image'))).toEqual(PICTURE);
  });
});

describe('a beer from the library, when nothing is sent', () => {
  it("says it couldn't find it, and leaves the tap alone", async () => {
    const [one, two] = await start(libraryTap([BERLIN]), libraryTap([MOON_DOG]));
    const result = await showLibraryBeer(ask('hazy ipa', [one!.tap, two!.tap]), { lines });

    expect(result.answer).toEqual({
      ok: false,
      code: 'not_in_library',
      speech: "I couldn't find hazy ipa in the library.",
    });
    expect(asked(one!)).toEqual(['GET /library']);
  });

  it('names the beers that fit as well as each other', async () => {
    const [one, two] = await start(libraryTap([BERLIN]), libraryTap([MOON_DOG]));
    const result = await showLibraryBeer(ask('lager', [one!.tap, two!.tap]), { lines });

    expect(result.answer).toEqual({
      ok: false,
      code: 'several_in_library',
      speech:
        'More than one beer fits lager: Moon Dog Lager and Berlin Lager. Say more of its name.',
    });
    expect(asked(one!)).toEqual(['GET /library']);
  });

  it('names only the first few when many fit', async () => {
    const lagers = ['Aa', 'Bb', 'Cc', 'Dd', 'Ee', 'Ff'].map((word, index) => ({
      id: `0000000${index}`,
      name: `${word} Lager`,
      shownAt: `2026-12-0${index + 1}T10:00:00Z`,
    }));
    const [one] = await start(libraryTap(lagers));
    const result = await showLibraryBeer(ask('lager', [one!.tap]), { lines });

    expect(result.answer).toMatchObject({
      speech:
        'More than one beer fits lager: Ff Lager, Ee Lager, Dd Lager and 3 more. Say more of its name.',
    });
  });

  it('says no library could be reached when no tap answers', async () => {
    const result = await showLibraryBeer(
      ask('berlin lager', [await closedTap(), await closedTap()]),
      { lines }
    );

    expect(result.answer).toEqual({
      ok: false,
      code: 'library_unreachable',
      speech: "I couldn't reach any tap's library.",
    });
  });

  it('says so when no tap that has it can give its picture', async () => {
    const [one, two] = await start(libraryTap([]), libraryTap([BERLIN], { files: false }));
    const result = await showLibraryBeer(ask('berlin lager', [one!.tap, two!.tap]), { lines });

    expect(result.answer).toEqual({
      ok: false,
      code: 'library_unreachable',
      speech:
        "Berlin Lager's picture couldn't be fetched from any tap, so nothing was sent to Tap 1.",
    });
    expect(asked(one!)).toEqual(['GET /library']);
  });

  it("says so when its picture can't be read", async () => {
    const [one] = await start(libraryTap([BERLIN], { picture: Buffer.from('not a picture') }));
    const result = await showLibraryBeer(ask('berlin lager', [one!.tap]), { lines });

    expect(result.answer).toEqual({
      ok: false,
      code: 'source_failed',
      speech:
        "The library's picture of Berlin Lager couldn't be read, so nothing was sent to Tap 1.",
    });
    expect(asked(one!)).not.toContain('POST /image');
  });

  it("says nothing was sent when the asked-for tap doesn't answer", async () => {
    const [two] = await start(libraryTap([BERLIN]));
    const tap = await closedTap();
    const result = await showLibraryBeer(ask('berlin lager', [tap, two!.tap], tap), { lines });

    expect(result.answer).toEqual({
      ok: false,
      code: 'tap_unreachable',
      speech: "Tap 1 didn't answer, so nothing was sent.",
    });
    // Its library didn't answer, so the beer isn't even fetched.
    expect(asked(two!)).toEqual(['GET /library']);
  });

  it("sends nothing when the asked-for tap's library doesn't answer, as saving would replace the lines it keeps", async () => {
    const [one, two] = await start(
      (request) =>
        request.method === 'GET' && request.url.pathname === '/library'
          ? { status: 500, json: {} }
          : tapReplies()(request),
      libraryTap([{ ...BERLIN, lines: [ABV_LINE] }])
    );
    const result = await showLibraryBeer(ask('berlin lager', [one!.tap, two!.tap]), { lines });

    expect(result.answer).toEqual({
      ok: false,
      code: 'tap_refused',
      speech: 'Tap 1 answered with an error, so nothing was sent.',
    });
    expect(result.failure).toBe('Tap 1 answered GET /library with status 500.');
    expect(asked(one!)).toEqual(['GET /library']);
    expect(asked(two!)).toEqual(['GET /library']);
  });

  it('asks nothing once the deadline has passed', async () => {
    const [one] = await start(libraryTap([BERLIN]));
    const result = await showLibraryBeer(ask('berlin lager', [one!.tap]), {
      lines,
      signal: AbortSignal.abort(),
    });

    expect(result.answer).toEqual({
      ok: false,
      code: 'timed_out',
      speech: 'That took too long, so nothing was sent to Tap 1.',
    });
    expect(one!.received).toHaveLength(0);
  });
});

describe('a beer from the library, with its lines', () => {
  const linesSaved = async (fake: FakeTap) =>
    JSON.parse((await formFrom(fake)).get('lines') as string) as unknown;
  const sentBytes = (fake: FakeTap) =>
    new Uint8Array(fake.received.find((request) => request.url.pathname === '/image')!.body);

  it("comes with the lines of the copy shown last, and keeps them with the asked-for tap's copy", async () => {
    // Tap 2 showed it last, with these lines; tap 3 has an older copy, with others.
    const [one, two, three] = await start(
      libraryTap([]),
      libraryTap([{ ...BERLIN, lines: [NAME_LINE, ABV_LINE] }]),
      libraryTap([{ ...BERLIN, shownAt: '2026-11-01T10:00:00Z', lines: [NAME_LINE] }])
    );
    const result = await showLibraryBeer(ask('berlin lager', [one!.tap, two!.tap, three!.tap]), {
      lines,
    });

    expect(result.answer).toMatchObject({
      ok: true,
      speech: 'Sent Berlin Lager, 4.8% ABV, to Tap 1, and saved it to its library.',
    });
    expect(asked(two!)).toEqual([
      'GET /library',
      'GET /library/b0b0b0b0.jpg',
      'GET /library/b0b0b0b0.thumb.jpg',
      'GET /library/b0b0b0b0.lines',
    ]);
    expect(asked(three!)).toEqual(['GET /library']);
    expect(result.lines).toEqual([NAME_LINE, ABV_LINE]);
    expect(await linesSaved(one!)).toEqual([NAME_LINE, ABV_LINE]);

    // Drawn over the picture the tap takes, never the library's.
    const image = await decodeImage(PICTURE);

    expect(sentBytes(one!)).toEqual(composeBeer(image, false, [NAME_LINE, ABV_LINE]).bytes);
    expect(await bytesOf((await formFrom(one!)).get('image'))).toEqual(PICTURE);
  });

  it("comes with none when the copy shown last has none, taking the asked-for tap's away", async () => {
    const [one, two] = await start(
      libraryTap([{ ...BERLIN, shownAt: '2026-11-01T10:00:00Z', lines: [NAME_LINE] }]),
      libraryTap([BERLIN])
    );
    const result = await showLibraryBeer(ask('berlin lager', [one!.tap, two!.tap]), { lines });

    expect(result.answer).toMatchObject({
      ok: true,
      speech: 'Sent Berlin Lager to Tap 1, and saved it to its library.',
    });
    expect([...asked(one!), ...asked(two!)]).not.toContain('GET /library/b0b0b0b0.lines');
    expect(await linesSaved(one!)).toEqual([]);
  });

  it('has the ABV said put in its ABV line, keeping the rest', async () => {
    const [one] = await start(libraryTap([{ ...BERLIN, lines: [NAME_LINE, ABV_LINE] }]));
    const result = await showLibraryBeer(
      ask('berlin lager', [one!.tap], one!.tap, '5.2 percent.'),
      { lines }
    );
    const changed = [NAME_LINE, { ...ABV_LINE, text: '5.2% ABV' }];

    expect(result.answer).toMatchObject({
      ok: true,
      speech: 'Sent Berlin Lager, 5.2% ABV, to Tap 1, and saved it to its library.',
    });
    expect(result.lines).toEqual(changed);
    expect(await linesSaved(one!)).toEqual(changed);
  });

  it('gets an ABV line for the ABV said when it has none', async () => {
    const [one] = await start(libraryTap([BERLIN], { noLaser: true }));
    const result = await showLibraryBeer(
      ask('berlin lager', [one!.tap], one!.tap, 'four and a half'),
      { lines }
    );

    expect(result.answer).toMatchObject({
      ok: true,
      speech: 'Sent Berlin Lager, 4.5% ABV, to Tap 1, and saved it to its library.',
    });
    expect(await linesSaved(one!)).toEqual([abvLine(4.5)]);
    expect(sentBytes(one!)).toEqual(
      composeBeer(await decodeImage(PICTURE), true, [abvLine(4.5)]).bytes
    );
  });

  it("says so when the ABV said can't be read, and asks no tap", async () => {
    const [one] = await start(libraryTap([BERLIN]));
    const result = await showLibraryBeer(ask('berlin lager', [one!.tap], one!.tap, 'fifty-two.'), {
      lines,
    });

    expect(result.answer).toEqual({
      ok: false,
      code: 'abv_not_understood',
      speech: "I couldn't make an ABV of fifty-two, so nothing was sent to Tap 1.",
    });
    expect(one!.received).toHaveLength(0);
  });

  it("sends nothing when its lines can't be fetched", async () => {
    const [one, two] = await start(
      libraryTap([]),
      libraryTap([{ ...BERLIN, lines: [NAME_LINE] }], {
        linesReply: { status: 500, json: { success: false } },
      })
    );
    const result = await showLibraryBeer(ask('berlin lager', [one!.tap, two!.tap]), { lines });

    expect(result.answer).toEqual({
      ok: false,
      code: 'library_unreachable',
      speech: "Berlin Lager's lines of text couldn't be fetched, so nothing was sent to Tap 1.",
    });
    expect(asked(one!)).toEqual(['GET /library']);
  });
});
