import { mergeLibraries, type TapLibrary } from '@chromeq/davbar-web/library';
import { describe, expect, it } from 'vitest';

import { findInLibrary, wordsOf } from '../src/library-search.ts';
import type { Tap } from '../src/taps.ts';

const tap = (number: number): Tap => ({
  deviceName: `Tap ${number}`,
  deviceId: `tap${number}`,
  url: `http://davbar-tap${number}.local/`,
});

// One tap's library with beers of these names, the last shown last, as the
// merged list then has it first.
const libraryOf = (names: Array<string | null>): TapLibrary => ({
  tap: tap(1),
  capacity: 30,
  beers: names.map((name, index) => ({
    id: index.toString(16).padStart(8, '0'),
    name,
    lines: false,
    shownAt: `2026-12-${String(index + 1).padStart(2, '0')}T10:00:00Z`,
  })),
});

// The name found, the names that fit as well as each other, or null.
const find = (query: string, names: Array<string | null>) => {
  const found = findInLibrary(query, mergeLibraries([libraryOf(names)]));

  return found.kind === 'found' ? found.beer.name : found.kind === 'several' ? found.names : null;
};

describe("finding a beer by name, as the plan's table has it", () => {
  it.each<[string, string[], string | string[] | null]>([
    ['berlin lager', ['Berlin Lager', 'Drop Bear Draught'], 'Berlin Lager'],
    ['Berlin Lager.', ['Berlin Lager'], 'Berlin Lager'],
    ['drop bear', ['Drop Bear Draught'], 'Drop Bear Draught'],
    ['drop bear draft', ['Drop Bear Draught'], 'Drop Bear Draught'],
    ['lager', ['Berlin Lager', 'Moon Dog - Lager'], ['Moon Dog - Lager', 'Berlin Lager']],
    ['berlin lagr', ['Berlin Lager'], 'Berlin Lager'],
    ['hazy ipa', ['Berlin Lager'], null],
  ])('"%s" in %j finds %j', (query, names, expected) => {
    expect(find(query, names)).toEqual(expected);
  });
});

describe('finding a beer by name', () => {
  it('compares words without accents, punctuation or capitals', () => {
    expect(wordsOf("Scotty's Oatmeal-Stout (Märzen) & Co.")).toEqual([
      'scottys',
      'oatmeal',
      'stout',
      'marzen',
      'co',
    ]);
    expect(find('scottys oatmeal stout', ["Scotty's Oatmeal Stout"])).toBe(
      "Scotty's Oatmeal Stout"
    );
    expect(find('marzen', ['Märzen'])).toBe('Märzen');
    expect(find('hop and go', ['Hop & Go'])).toBe('Hop & Go');
  });

  it('allows one letter out only in words of 4 letters or more', () => {
    expect(find('sour batch kid', ['Sour Batch Kids'])).toBe('Sour Batch Kids');
    expect(find('drop beer', ['Drop Bear Draught'])).toBe('Drop Bear Draught');
    expect(find('berlin lagerr', ['Berlin Lager'])).toBe('Berlin Lager');
    expect(find('ail', ['Pale Ale'])).toBeNull();
    expect(find('berlin largest', ['Berlin Lager'])).toBe('Berlin Lager');
    expect(find('lagged', ['Lager'])).toBeNull();
  });

  it('counts each word of a name once, however many words said are close to it', () => {
    // Three ways of saying one word match Lager's one word once: 1 of 3 words.
    expect(find('lager lagerr lagers', ['Lager'])).toBeNull();
    // 1 of 2 is still half.
    expect(find('lager lagerr', ['Lager'])).toBe('Lager');
    // The exact word takes it, whichever was said first.
    expect(find('lagerr lager stout', ['Lager', 'Moon Dog Lager Stout'])).toBe(
      'Moon Dog Lager Stout'
    );
  });

  it('needs at least half the words said to match', () => {
    expect(find('berlin pils', ['Berlin Lager'])).toBe('Berlin Lager');
    expect(find('the hazy berlin pils', ['Berlin Lager'])).toBeNull();
  });

  it('prefers exact words, then a name said whole, before calling it a tie', () => {
    expect(find('lager', ['Berlin Lagers', 'Moon Dog Lager'])).toBe('Moon Dog Lager');
    expect(find('lager', ['Berlin Lager', 'Lager'])).toBe('Lager');
    expect(find('pale ale', ['Old Mate Pale Ale', 'Pacific Pale Ale'])).toEqual([
      'Pacific Pale Ale',
      'Old Mate Pale Ale',
    ]);
  });

  it('counts a name once, however many beers have it, and finds the one shown last', () => {
    const found = findInLibrary(
      'berlin lager',
      mergeLibraries([libraryOf(['Berlin Lager', 'berlin lager.', 'Drop Bear Draught'])])
    );

    expect(found).toMatchObject({ kind: 'found', beer: { id: '00000001', name: 'berlin lager.' } });
  });

  it('never finds a beer without a name', () => {
    expect(find('berlin lager', [null, null])).toBeNull();
    expect(find('...', ['Berlin Lager'])).toBeNull();
  });
});
