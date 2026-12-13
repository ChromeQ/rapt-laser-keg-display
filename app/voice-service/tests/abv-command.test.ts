import { sourceText, type PictureSource } from '@chromeq/davbar-web/picture-source';
import { abvLine, type TextLine } from '@chromeq/davbar-web/text-lines';
import { afterEach, describe, expect, it } from 'vitest';

import { composeBeer, decodeImage } from '../src/beer-picture.ts';
import { changeAbv, type AbvCommand } from '../src/commands.ts';
import type { Tap } from '../src/taps.ts';
import {
  closedTap,
  formOf,
  startFakeTap,
  type FakeTap,
  type Received,
  type Reply,
} from './fake-tap.ts';
import { libraryTap, PICTURE, THUMBNAIL, type FakeBeer } from './library-tap.ts';

const lines = { empty: ['Gone too soon'], ready: ['Coming soon'] };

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
const ON_SCREEN: FakeBeer = {
  id: 'b0b0b0b0',
  name: 'Berlin Lager',
  shownAt: '2026-12-06T10:00:01Z',
  lines: [NAME_LINE, abvLine(4.8)],
};
const EARLIER: FakeBeer = {
  id: 'd0d0d0d0',
  name: 'Moon Dog Lager',
  shownAt: '2026-12-05T10:00:00Z',
};
const ALREADY_SAVED: Reply = { json: { success: true, id: 'b0b0b0b0', saved: false } };
// The tap's picture, as it says which beer it is.
const SHOWING = sourceText({ kind: 'beer', id: ON_SCREEN.id });

let fake: FakeTap | null = null;

const start = async (reply: (request: Received) => Reply) => {
  fake = await startFakeTap(reply);

  return fake;
};

afterEach(async () => {
  await fake?.close();
  fake = null;
});

const abvFor = (tap: Tap, abv: string): AbvCommand => ({ action: 'abv', tap, abv });

const asked = (tap: FakeTap) =>
  tap.received.map((request) => `${request.method} ${request.url.pathname}`);

const form = (tap: FakeTap) =>
  formOf(
    tap.received.find(
      (request) => request.method === 'POST' && request.url.pathname === '/library'
    )!
  );

const bytesOf = async (file: FormDataEntryValue | null) =>
  Buffer.from(await (file as File).arrayBuffer());

const sentBytes = (tap: FakeTap) =>
  new Uint8Array(tap.received.find((request) => request.url.pathname === '/image')!.body);

describe('changing the ABV', () => {
  it('changes it on the beer on the screen, and keeps it with the beer', async () => {
    const tap = await start(
      libraryTap([EARLIER, ON_SCREEN], { source: SHOWING, library: ALREADY_SAVED })
    );
    const result = await changeAbv(abvFor(tap.tap, '5.2%'), { lines });
    const changed = [NAME_LINE, { ...abvLine(4.8), text: '5.2% ABV' }];

    expect(result.answer).toEqual({
      ok: true,
      speech: 'Berlin Lager on Tap 1 is now 5.2% ABV.',
      tap: 'tap1',
      display: 'sent',
      product: { title: 'Berlin Lager' },
      library: { outcome: 'already-saved' },
    });
    expect(asked(tap)).toEqual([
      'GET /status',
      'GET /library',
      'GET /library/b0b0b0b0.jpg',
      'GET /library/b0b0b0b0.thumb.jpg',
      'GET /library/b0b0b0b0.lines',
      'POST /image',
      'POST /library',
    ]);
    expect(result.lines).toEqual(changed);

    // Drawn for the square with its lines, and its ID, as a beer is.
    expect(sentBytes(tap)).toEqual(composeBeer(await decodeImage(PICTURE), false, changed).bytes);
    expect(
      tap.received
        .find((request) => request.url.pathname === '/image')
        ?.url.searchParams.get('source')
    ).toBe(SHOWING);

    // Saved as the same beer, with the new lines.
    const saved = await form(tap);

    expect(await bytesOf(saved.get('image'))).toEqual(PICTURE);
    expect(await bytesOf(saved.get('thumbnail'))).toEqual(THUMBNAIL);
    expect(saved.get('name')).toBe('Berlin Lager');
    expect(JSON.parse(saved.get('lines') as string)).toEqual(changed);
  });

  it('adds an ABV line to a beer with none, on a tap with no laser on purpose', async () => {
    const tap = await start(
      libraryTap([{ ...ON_SCREEN, lines: undefined }], {
        source: SHOWING,
        noLaser: true,
        library: ALREADY_SAVED,
      })
    );
    const result = await changeAbv(abvFor(tap.tap, 'four point eight'), { lines });

    expect(result.answer).toMatchObject({
      ok: true,
      speech: 'Berlin Lager on Tap 1 is now 4.8% ABV.',
    });
    expect(asked(tap)).not.toContain('GET /library/b0b0b0b0.lines');
    expect(sentBytes(tap)).toEqual(
      composeBeer(await decodeImage(PICTURE), true, [abvLine(4.8)]).bytes
    );
    expect(JSON.parse((await form(tap)).get('lines') as string)).toEqual([abvLine(4.8)]);
  });

  it('calls a beer with no name "the beer"', async () => {
    const tap = await start(
      libraryTap([{ ...ON_SCREEN, name: null }], { source: SHOWING, library: ALREADY_SAVED })
    );
    const result = await changeAbv(abvFor(tap.tap, '6'), { lines });

    expect(result.answer).toMatchObject({
      ok: true,
      speech: 'The beer on Tap 1 is now 6.0% ABV.',
      product: null,
    });
    expect((await form(tap)).get('name')).toBeNull();
  });

  it("says so when the new ABV isn't kept with the beer", async () => {
    const tap = await start(
      libraryTap([ON_SCREEN], {
        source: SHOWING,
        library: {
          status: 503,
          json: { success: false, message: 'Another beer is being saved. Try again in a moment.' },
        },
      })
    );
    const result = await changeAbv(abvFor(tap.tap, '5.2'), { lines });

    expect(result.answer).toMatchObject({
      ok: true,
      speech:
        "Berlin Lager on Tap 1 is now 5.2% ABV, but the new ABV wasn't kept in its library: another beer is being saved. Try again in a moment.",
      library: { outcome: 'failed' },
    });
  });
});

describe('changing the ABV, when nothing is sent', () => {
  const keg: PictureSource = {
    kind: 'keg',
    state: 'ready',
    line: 'Coming soon',
    date: '2026-12-06T10:00:01Z',
  };
  const text: PictureSource = {
    kind: 'text',
    background: { style: 'solid', colour: '#000000', endColour: '#000000' },
    lines: [
      {
        text: 'Back soon',
        align: 'centre',
        y: 0.5,
        size: 48,
        font: 'Roboto',
        bold: true,
        colour: 'white',
        outline: null,
        thickness: 'normal',
      },
    ],
  };

  // Each with the beer shown last in its library just after the picture was
  // sent, so the times alone would take it for the beer on the screen.
  it.each<[string, FakeBeer[], string | null, string]>([
    [
      "its picture doesn't say which beer it is, such as a keg board moved in the square, or a beer marked shown again from Make room",
      [EARLIER, ON_SCREEN],
      null,
      "Its picture doesn't say which beer it is.",
    ],
    [
      'its picture is a keg state',
      [EARLIER, ON_SCREEN],
      sourceText(keg),
      'Its picture is a keg state.',
    ],
    ['its picture is text', [EARLIER, ON_SCREEN], sourceText(text), 'Its picture is text.'],
    [
      "its beer isn't in its library, as it was full or the beer was removed",
      [EARLIER],
      SHOWING,
      "Its beer, b0b0b0b0, isn't in its library.",
    ],
    ['its library is empty', [], SHOWING, "Its beer, b0b0b0b0, isn't in its library."],
  ])("says the tap isn't showing a library beer when %s", async (_case, beers, source, failure) => {
    const tap = await start(libraryTap(beers, { source, updated: '2026-12-06T10:00:00Z' }));
    const result = await changeAbv(abvFor(tap.tap, '5.2'), { lines });

    expect(result.answer).toEqual({
      ok: false,
      code: 'no_beer_on_tap',
      speech: "Tap 1 isn't showing a beer from its library, so its ABV wasn't changed.",
    });
    expect(result.failure).toBe(failure);
    expect(asked(tap)).toEqual(['GET /status', 'GET /library']);
  });

  it("asks the tap nothing when the ABV said can't be read", async () => {
    const tap = await start(libraryTap([ON_SCREEN], { source: SHOWING }));
    const result = await changeAbv(abvFor(tap.tap, 'twenty five'), { lines });

    expect(result.answer).toEqual({
      ok: false,
      code: 'abv_not_understood',
      speech: "I couldn't make an ABV of twenty five, so nothing was sent to Tap 1.",
    });
    // The log never repeats what was said.
    expect(result.failure).toBe('Not an ABV of 0 to 20%.');
    expect(tap.received).toHaveLength(0);
  });

  it("says so when the beer's lines can't be fetched", async () => {
    const tap = await start(
      libraryTap([ON_SCREEN], { source: SHOWING, linesReply: { status: 500, json: {} } })
    );
    const result = await changeAbv(abvFor(tap.tap, '5.2'), { lines });

    expect(result.answer).toEqual({
      ok: false,
      code: 'tap_refused',
      speech: 'Tap 1 answered with an error, so nothing was sent.',
    });
    expect(asked(tap)).not.toContain('POST /image');
  });

  it("says nothing was sent when the tap doesn't answer", async () => {
    const result = await changeAbv(abvFor(await closedTap(), '5.2'), { lines });

    expect(result.answer).toEqual({
      ok: false,
      code: 'tap_unreachable',
      speech: "Tap 1 didn't answer, so nothing was sent.",
    });
  });
});
