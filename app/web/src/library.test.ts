import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  beerIdOf,
  beerOnScreen,
  fetchTapLibrary,
  inBatches,
  nameProblem,
  namesText,
  removalPlan,
  removalSummary,
  removeBeers,
  renameBeer,
  renameSummary,
  formatLastShown,
  mergeLibraries,
  nameFromAddress,
  nameFromFile,
  saveBeer,
  sourceTap,
  tapAddress,
  tapsWith,
  tidyName,
  fetchBeerLines,
  type TapBeer,
  type TapLibrary,
} from './library';
import { abvLine } from './text-lines';

const tap = (number: number) => ({
  deviceName: `Tap ${number}`,
  deviceId: `tap${number}`,
  url: `http://davbar-tap${number}.local/`,
  remotePort: 2723 + number,
});

// A tap's library. A beer left without lines has none.
const library = (
  number: number,
  beers: Array<Omit<TapBeer, 'lines'> & { lines?: boolean }>
): TapLibrary => ({
  tap: tap(number),
  beers: beers.map((beer) => ({ ...beer, lines: beer.lines ?? false })),
  capacity: 30,
});

describe('the grid of every tap', () => {
  const merged = mergeLibraries([
    library(1, [
      { id: 'aaaaaaaa', name: null, shownAt: '2026-11-01T10:00:00Z' },
      { id: 'bbbbbbbb', name: null, shownAt: null },
    ]),
    library(2, [
      { id: 'aaaaaaaa', name: null, shownAt: '2026-11-09T12:00:00Z' },
      { id: 'cccccccc', name: null, shownAt: '2026-03-02T20:00:00Z' },
      { id: 'bbbbbbbb', name: null, shownAt: null },
    ]),
    library(3, []),
  ]);

  it('shows each beer once, last shown first, with unknown dates last', () => {
    expect(merged.map((beer) => beer.id)).toEqual(['aaaaaaaa', 'cccccccc', 'bbbbbbbb']);
  });

  it('says which tap showed each beer last', () => {
    expect(merged[0]!.lastShown).toEqual({ tap: tap(2), at: '2026-11-09T12:00:00Z' });
    expect(merged[0]!.taps.map((each) => each.deviceName)).toEqual(['Tap 1', 'Tap 2']);
    expect(merged[2]!.lastShown).toEqual({ tap: tap(1), at: null });
  });

  it("fetches files from this tap when it has the beer, otherwise the last tap's", () => {
    expect(sourceTap(merged[0]!, 'tap1')).toEqual(tap(1));
    expect(sourceTap(merged[1]!, 'tap1')).toEqual(tap(2));
  });

  it('words the last showing for the grid', () => {
    const now = new Date('2026-11-11T09:00:00Z');

    expect(formatLastShown(merged[0]!, now)).toBe('Tap 2 · 9 Nov');
    expect(formatLastShown(merged[2]!, now)).toBe('Tap 1');

    const lastYear = mergeLibraries([
      library(3, [{ id: 'dddddddd', name: null, shownAt: '2025-03-02T09:00:00Z' }]),
    ]);
    expect(formatLastShown(lastYear[0]!, now)).toBe('Tap 3 · Mar 2025');
  });

  it('names the taps still being asked, or not reached, as a list', () => {
    expect(namesText(['Tap 2'])).toBe('Tap 2');
    expect(namesText(['Tap 2', 'Tap 3'])).toBe('Tap 2 and Tap 3');
    expect(namesText(['Tap 1', 'Tap 2', 'Tap 3'])).toBe('Tap 1, Tap 2 and Tap 3');
  });
});

describe("a beer's name in the grid", () => {
  const nameOf = (libraries: TapLibrary[]) => mergeLibraries(libraries)[0]!.name;

  it('is the name on the copy shown last, as a tap that was off keeps an old name', () => {
    expect(
      nameOf([
        library(1, [{ id: 'aaaaaaaa', name: 'Old Name', shownAt: '2026-11-01T10:00:00Z' }]),
        library(2, [{ id: 'aaaaaaaa', name: 'Berlin Lager', shownAt: '2026-11-09T12:00:00Z' }]),
        library(3, [{ id: 'aaaaaaaa', name: 'Older Name', shownAt: '2026-10-01T10:00:00Z' }]),
      ])
    ).toBe('Berlin Lager');
  });

  it('comes from a copy with a name, even if one without was shown later', () => {
    expect(
      nameOf([
        library(1, [{ id: 'aaaaaaaa', name: null, shownAt: '2026-11-09T12:00:00Z' }]),
        library(2, [{ id: 'aaaaaaaa', name: 'Berlin Lager', shownAt: '2026-11-01T10:00:00Z' }]),
        library(3, [{ id: 'aaaaaaaa', name: null, shownAt: null }]),
      ])
    ).toBe('Berlin Lager');
  });

  it("takes a copy shown at an unknown time last, and is null when no copy's named", () => {
    expect(
      nameOf([
        library(1, [{ id: 'aaaaaaaa', name: 'Unknown Time', shownAt: null }]),
        library(2, [{ id: 'aaaaaaaa', name: 'Berlin Lager', shownAt: '2026-11-01T10:00:00Z' }]),
      ])
    ).toBe('Berlin Lager');
    expect(
      nameOf([
        library(1, [{ id: 'aaaaaaaa', name: null, shownAt: null }]),
        library(2, [{ id: 'aaaaaaaa', name: null, shownAt: '2026-11-01T10:00:00Z' }]),
      ])
    ).toBeNull();
  });
});

describe("a beer's lines in the grid", () => {
  const linesFrom = (libraries: TapLibrary[]) => mergeLibraries(libraries)[0]!.linesFrom;

  it('come from the copy shown last, as each showing keeps the lines it had', () => {
    expect(
      linesFrom([
        library(1, [{ id: 'aaaaaaaa', name: null, lines: true, shownAt: '2026-11-01T10:00:00Z' }]),
        library(2, [{ id: 'aaaaaaaa', name: null, lines: true, shownAt: '2026-11-09T12:00:00Z' }]),
        library(3, [{ id: 'aaaaaaaa', name: null, lines: true, shownAt: null }]),
      ])
    ).toEqual(tap(2));
  });

  it('are none when the copy shown last had none, though an older one had', () => {
    expect(
      linesFrom([
        library(1, [{ id: 'aaaaaaaa', name: null, lines: true, shownAt: '2026-11-01T10:00:00Z' }]),
        library(2, [{ id: 'aaaaaaaa', name: null, shownAt: '2026-11-09T12:00:00Z' }]),
      ])
    ).toBeNull();
    expect(
      linesFrom([
        library(2, [{ id: 'aaaaaaaa', name: null, shownAt: '2026-11-09T12:00:00Z' }]),
        library(1, [{ id: 'aaaaaaaa', name: null, lines: true, shownAt: '2026-11-01T10:00:00Z' }]),
      ])
    ).toBeNull();
  });

  it("are fetched from that tap, and fail when they can't be", async () => {
    vi.stubEnv('DEV', false);
    const lines = [abvLine(5.2)];
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(lines)));
    vi.stubGlobal('fetch', fetch);

    expect(await fetchBeerLines(tap(2), 'tap1', 'aaaaaaaa')).toEqual(lines);
    expect(fetch.mock.calls[0]![0]).toBe('http://davbar-tap2.local/library/aaaaaaaa.lines');

    // Only asked for when the library says the beer has lines, so a 404 means
    // they've gone missing: not none.
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Not found', { status: 404 })));
    await expect(fetchBeerLines(tap(2), 'tap1', 'aaaaaaaa')).rejects.toThrow(/status 404/);

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{', { status: 200 })));
    await expect(fetchBeerLines(tap(2), 'tap1', 'aaaaaaaa')).rejects.toThrow(/invalid response/);

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 500 })));
    await expect(fetchBeerLines(tap(2), 'tap1', 'aaaaaaaa')).rejects.toThrow(/status 500/);

    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
});

describe('naming a beer', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('trims spaces from the ends and between words, as the tap does', () => {
    expect(tidyName('  Berlin    Lager  ')).toBe('Berlin Lager');
    expect(tidyName('   ')).toBe('');
    expect(tidyName('Berlin\tLager\r\n')).toBe('Berlin Lager');
  });

  it('allows 40 characters on one line, counting an emoji as one', () => {
    expect(nameProblem('x'.repeat(40))).toBeNull();
    expect(nameProblem('🍺'.repeat(40))).toBeNull();
    expect(nameProblem('Märzen (5.8%) & Co.')).toBeNull();
    expect(nameProblem('x'.repeat(41))).toMatch(/at most 40 characters/);
    expect(nameProblem('Berlin\nLager')).toMatch(/on one line/);
    expect(nameProblem('Berlin\u0085Lager')).toMatch(/on one line/);
  });

  it('renames it on each tap that has it', () => {
    expect(
      tapsWith(
        [
          library(1, [{ id: 'aaaaaaaa', name: null, shownAt: null }]),
          library(2, [{ id: 'bbbbbbbb', name: null, shownAt: null }]),
          library(3, [{ id: 'aaaaaaaa', name: 'Old', shownAt: null }]),
        ],
        'aaaaaaaa'
      )
    ).toEqual([tap(1), tap(3)]);
  });

  it('sends the ID and name to the tap, and says why a tap turned it down', async () => {
    vi.stubEnv('DEV', false);
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, id: 'aaaaaaaa', name: 'Märzen & Co' }))
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: false, message: "This tap doesn't have that beer." }),
          {
            status: 404,
          }
        )
      )
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetch);

    expect(await renameBeer(tap(2), 'tap1', 'aaaaaaaa', 'Märzen & Co')).toEqual({
      tap: tap(2),
      error: null,
    });
    expect(fetch.mock.calls[0]![0]).toBe('http://davbar-tap2.local/library/name');
    expect(fetch.mock.calls[0]![1].method).toBe('POST');
    expect(String(fetch.mock.calls[0]![1].body)).toBe('id=aaaaaaaa&name=M%C3%A4rzen+%26+Co');

    expect(await renameBeer(tap(2), 'tap1', 'aaaaaaaa', 'Märzen & Co')).toEqual({
      tap: tap(2),
      error: "This tap doesn't have that beer.",
    });
    expect(await renameBeer(tap(3), 'tap1', 'aaaaaaaa', '')).toEqual({
      tap: tap(3),
      error: "it didn't answer.",
    });
  });

  it("takes a beer's name from its picture's file name", () => {
    expect(nameFromFile('berlin-lager.png')).toBe('Berlin Lager');
    expect(nameFromFile('drop_bear_IPA.jpeg')).toBe('Drop Bear IPA');
    expect(nameFromFile("scotty's oatmeal stout.webp")).toBe("Scotty's Oatmeal Stout");
    expect(nameFromFile('FRESH3-DROPBEAR_1024x1024.jpg')).toBe('FRESH3 DROPBEAR');
    expect(nameFromFile('märzen+bock.png')).toBe('Märzen Bock');
    expect(nameFromFile('Berlin Lager')).toBe('Berlin Lager');
    expect(nameFromFile(`${'word '.repeat(9)}words.png`)).toBe(`${'Word '.repeat(7)}Word`);
    expect([...nameFromFile(`${'x'.repeat(50)}.png`)]).toHaveLength(40);
  });

  it("gives no name for a camera's, a screenshot's or a paste's file name", () => {
    for (const fileName of [
      'IMG_1234.JPG',
      'IMG-20261203-WA0001.jpg',
      'PXL_20261203_101010123.jpg',
      'Screenshot 2026-12-03 at 10.00.00.png',
      'Screenshot_20261203-101010.png',
      'DSC_0042.jpg',
      'image.png',
      'image (1).png',
      'photo_2026-12-03.jpg',
      '20261203_101010.jpg',
      '3f2a9c1e4b5c6d7e8f90.jpg',
    ]) {
      expect(nameFromFile(fileName), fileName).toBe('');
    }

    // Names that only start like a camera's are kept.
    expect(nameFromFile('imperial-stout.png')).toBe('Imperial Stout');
    expect(nameFromFile('photogenic-pale.png')).toBe('Photogenic Pale');
  });

  it("takes a beer's name from the end of an image address", () => {
    expect(nameFromAddress('https://example.com/beers/berlin-lager.png?v=2')).toBe('Berlin Lager');
    expect(nameFromAddress('https://example.com/beers/Moon%20Dog%20Lager.jpg')).toBe(
      'Moon Dog Lager'
    );
    expect(nameFromAddress('https://example.com/beers/%E0%A4%A.jpg')).toBe('%E0%A4%A');
    expect(nameFromAddress('https://example.com/')).toBe('');
    expect(nameFromAddress('data:image/png;base64,iVBORw0KGgo=')).toBe('');
    expect(nameFromAddress('not an address')).toBe('');
  });

  it('says what came of it, and where a copy may keep its old name', () => {
    const ok = { tap: tap(1), error: null };

    expect(renameSummary([ok], [], 'Berlin Lager')).toBe('Named it Berlin Lager.');
    expect(renameSummary([ok], [], '')).toBe('Took its name away.');
    expect(
      renameSummary([ok, { tap: tap(2), error: "It didn't answer." }], ['Tap 3'], 'Berlin Lager')
    ).toBe(
      "Named it Berlin Lager. Tap 2 couldn't rename it: it didn't answer. Tap 3 couldn't be reached, so any copy there keeps its old name."
    );
    expect(renameSummary([{ tap: tap(1), error: 'Too long.' }], [], 'x')).toBe(
      "Nothing was renamed. Tap 1 couldn't rename it: too long."
    );
  });
});

describe('asking the taps', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("asks this page's tap by a relative address, and others by name", () => {
    vi.stubEnv('DEV', false);

    expect(tapAddress(tap(1), 'tap1', 'library')).toBe('/library');
    expect(tapAddress(tap(2), 'tap1', 'library/aaaaaaaa.jpg')).toBe(
      'http://davbar-tap2.local/library/aaaaaaaa.jpg'
    );
  });

  it('asks other taps through the proxy, with the login, when this page came that way', async () => {
    vi.stubEnv('DEV', false);
    vi.stubGlobal('location', { protocol: 'https:', hostname: 'home.example.org' });

    expect(tapAddress(tap(1), 'tap1', 'library')).toBe('/library');
    expect(tapAddress(tap(2), 'tap1', 'library/aaaaaaaa.jpg')).toBe(
      'https://home.example.org:2725/library/aaaaaaaa.jpg'
    );

    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ capacity: 30, beers: [] })));
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    vi.stubGlobal('fetch', fetch);
    await fetchTapLibrary(tap(3), 'tap1');
    expect(fetch).toHaveBeenCalledWith(
      'https://home.example.org:2726/library',
      expect.objectContaining({ credentials: 'include' })
    );
    // Long enough to type the login in the browser's box
    expect(timeout).toHaveBeenCalledWith(120000);
    timeout.mockRestore();
  });

  it('asks other taps without the login at home', async () => {
    vi.stubEnv('DEV', false);
    vi.stubGlobal('location', { protocol: 'http:', hostname: 'davbar-tap1.local' });

    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ capacity: 30, beers: [] })));
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    vi.stubGlobal('fetch', fetch);
    await fetchTapLibrary(tap(3), 'tap1');
    expect(fetch).toHaveBeenCalledWith(
      'http://davbar-tap3.local/library',
      expect.objectContaining({ credentials: 'same-origin' })
    );
    expect(timeout).toHaveBeenCalledWith(6000);
    timeout.mockRestore();
  });

  it('asks every tap by name from the dev server', () => {
    vi.stubEnv('DEV', true);

    expect(tapAddress(tap(1), 'tap1', 'library')).toBe('http://davbar-tap1.local/library');
  });

  it("reads a tap's list and turns down anything else", async () => {
    vi.stubEnv('DEV', false);
    const answer = (body: unknown) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body)));

    vi.stubGlobal(
      'fetch',
      answer({ capacity: 30, beers: [{ id: 'aaaaaaaa', name: 'Berlin Lager', shownAt: null }] })
    );
    expect(await fetchTapLibrary(tap(2), 'tap1')).toEqual(
      library(2, [{ id: 'aaaaaaaa', name: 'Berlin Lager', shownAt: null }])
    );

    vi.stubGlobal(
      'fetch',
      answer({ capacity: 30, beers: [{ id: '../image', name: null, shownAt: null }] })
    );
    await expect(fetchTapLibrary(tap(2), 'tap1')).rejects.toThrow(/invalid response/);

    vi.stubGlobal(
      'fetch',
      answer({ capacity: 30, beers: [{ id: 'aaaaaaaa', name: 7, shownAt: null }] })
    );
    await expect(fetchTapLibrary(tap(2), 'tap1')).rejects.toThrow(/invalid response/);

    vi.stubGlobal(
      'fetch',
      answer({ capacity: 30, beers: [{ id: 'aaaaaaaa', name: null, lines: true, shownAt: null }] })
    );
    expect(await fetchTapLibrary(tap(2), 'tap1')).toEqual(
      library(2, [{ id: 'aaaaaaaa', name: null, lines: true, shownAt: null }])
    );

    vi.stubGlobal(
      'fetch',
      answer({ capacity: 30, beers: [{ id: 'aaaaaaaa', name: null, lines: 'yes', shownAt: null }] })
    );
    await expect(fetchTapLibrary(tap(2), 'tap1')).rejects.toThrow(/invalid response/);
  });

  it("reads a list from a tap's firmware from before names or lines as beers with none", async () => {
    vi.stubEnv('DEV', false);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ capacity: 30, beers: [{ id: 'aaaaaaaa', shownAt: null }] }))
        )
    );

    expect(await fetchTapLibrary(tap(2), 'tap1')).toEqual(
      library(2, [{ id: 'aaaaaaaa', name: null, shownAt: null }])
    );
  });

  it('says whether the beer was saved, was there already, or the library is full', async () => {
    vi.stubEnv('DEV', false);
    const picture = new Blob(['jpeg'], { type: 'image/jpeg' });
    const answer = (status: number, body: unknown) =>
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }))
      );

    answer(200, { success: true, saved: true, id: 'aaaaaaaa' });
    expect(await saveBeer('/library', picture, picture)).toEqual({
      outcome: 'saved',
      id: 'aaaaaaaa',
    });

    answer(200, { success: true, saved: false, id: 'aaaaaaaa' });
    expect(await saveBeer('/library', picture, picture)).toEqual({
      outcome: 'already-saved',
      id: 'aaaaaaaa',
    });

    answer(409, { success: false, full: true, message: 'Full.' });
    expect(await saveBeer('/library', picture, picture)).toEqual({
      outcome: 'full',
      message: 'Full.',
    });

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await saveBeer('/library', picture, picture)).toEqual({
      outcome: 'failed',
      message: "the tap didn't answer.",
    });
  });

  it('sends a name with the beer when it has one', async () => {
    vi.stubEnv('DEV', false);
    const picture = new Blob(['jpeg'], { type: 'image/jpeg' });
    const fetch = vi
      .fn()
      .mockImplementation(
        async () => new Response(JSON.stringify({ success: true, saved: true, id: 'aaaaaaaa' }))
      );
    vi.stubGlobal('fetch', fetch);

    await saveBeer('/library', picture, picture, 'Märzen & Co');
    await saveBeer('/library', picture, picture);
    await saveBeer('/library', picture, picture, '', '[{"text":"5.2% ABV"}]');
    await saveBeer('/library', picture, picture, '', '[]');

    const named = fetch.mock.calls[0]![1].body as FormData;
    const unnamed = fetch.mock.calls[1]![1].body as FormData;
    const lined = fetch.mock.calls[2]![1].body as FormData;
    const unlined = fetch.mock.calls[3]![1].body as FormData;

    expect(named.get('name')).toBe('Märzen & Co');
    expect(named.get('image')).toBeInstanceOf(Blob);
    expect(unnamed.has('name')).toBe(false);
    // Lines go when given, "[]" taking a copy's away, and not otherwise, when the
    // copy keeps its own.
    expect(named.has('lines')).toBe(false);
    expect(lined.get('lines')).toBe('[{"text":"5.2% ABV"}]');
    expect(unlined.get('lines')).toBe('[]');
  });
});

describe('removing beers from every tap', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('asks each tap to remove only the chosen beers it has', () => {
    const plan = removalPlan(
      [
        library(1, [
          { id: 'aaaaaaaa', name: null, shownAt: null },
          { id: 'bbbbbbbb', name: null, shownAt: null },
        ]),
        library(2, [{ id: 'aaaaaaaa', name: null, shownAt: null }]),
        library(3, [{ id: 'cccccccc', name: null, shownAt: null }]),
      ],
      ['aaaaaaaa', 'bbbbbbbb']
    );

    expect(plan).toEqual([
      { tap: tap(1), ids: ['aaaaaaaa', 'bbbbbbbb'] },
      { tap: tap(2), ids: ['aaaaaaaa'] },
    ]);
  });

  it('sends at most 10 at a time', () => {
    const ids = Array.from({ length: 23 }, (_, index) => String(index));

    expect(inBatches(ids, 10).map((batch) => batch.length)).toEqual([10, 10, 3]);
    expect(inBatches([], 10)).toEqual([]);
  });

  it('removes in batches, and stops at a batch the tap turns down', async () => {
    vi.stubEnv('DEV', false);
    const ids = Array.from({ length: 12 }, (_, index) => `0000000${index.toString(16)}`.slice(-8));
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, removed: 10 })))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: false, message: "Some beers couldn't be removed. Try again." }),
          {
            status: 500,
          }
        )
      );
    vi.stubGlobal('fetch', fetch);

    const result = await removeBeers(tap(2), 'tap1', ids);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0]![0]).toBe('http://davbar-tap2.local/library/remove');
    expect(String(fetch.mock.calls[1]![1].body)).toBe(`ids=${ids.slice(10).join('%2C')}`);
    expect(result.removed).toEqual(ids.slice(0, 10));
    expect(result.error).toBe("Some beers couldn't be removed. Try again.");
  });

  it('says what was removed, and where it may not have been', () => {
    const ok = { tap: tap(1), removed: ['aaaaaaaa', 'bbbbbbbb'], error: null };

    expect(removalSummary([ok, { tap: tap(2), removed: ['aaaaaaaa'], error: null }], [])).toBe(
      'Removed 2 beers.'
    );
    expect(
      removalSummary([ok, { tap: tap(2), removed: [], error: "it didn't answer." }], ['Tap 3'])
    ).toBe(
      "Removed 2 beers. Tap 2 couldn't remove them: it didn't answer. Tap 3 couldn't be reached, so any copies there stay."
    );
    expect(removalSummary([{ tap: tap(1), removed: [], error: 'Full.' }], [])).toBe(
      "Nothing was removed. Tap 1 couldn't remove them: full."
    );
  });
});

describe("a beer's ID", () => {
  it("is its picture's CRC-32 as 8 lowercase hex digits, as the tap works it out", () => {
    const bytes = (text: string) => new TextEncoder().encode(text);

    expect(beerIdOf(bytes('123456789'))).toBe('cbf43926');
    expect(beerIdOf(new Uint8Array([0]))).toBe('d202ef8d');
    // Leading zeros kept
    expect(beerIdOf(bytes('&'))).toBe('000f6a70');
    expect(beerIdOf(new Uint8Array())).toBe('00000000');
  });
});

describe('the beer on the screen', () => {
  const beers = [
    { id: 'aaaaaaaa', name: null, shownAt: '2026-11-12T13:38:02Z' },
    { id: 'bbbbbbbb', name: null, shownAt: '2026-11-10T09:00:00Z' },
  ];

  it('is the beer its picture names, whenever any beer was shown', () => {
    expect(beerOnScreen(beers, { kind: 'beer', id: 'bbbbbbbb' })).toBe(beers[1]);
  });

  it("is none when the picture doesn't name a beer, or its library doesn't have it", () => {
    // Such as a keg board moved in the square, or a beer marked shown again from
    // Make room after another picture was sent
    expect(beerOnScreen(beers, null)).toBeNull();
    expect(
      beerOnScreen(beers, {
        kind: 'keg',
        state: 'ready',
        line: 'Coming soon',
        date: '2026-11-12T13:38:02Z',
      })
    ).toBeNull();
    // Turned away by a full library, or removed since
    expect(beerOnScreen(beers, { kind: 'beer', id: 'cccccccc' })).toBeNull();
    expect(beerOnScreen([], { kind: 'beer', id: 'aaaaaaaa' })).toBeNull();
  });
});
