// Finding a beer in the taps' libraries by its name, as spoken
// (docs/plans/2026-12-library-names.md, Finding a beer by name). Names and what
// was said are compared as words, loosely, as speech-to-text gets names a
// little wrong: "berlin lagr" finds Berlin Lager, and "drop bear draft" finds
// Drop Bear Draught.
import type { LibraryBeer } from '@chromeq/davbar-web/library';

// A beer with a name, as found.
export type NamedBeer = LibraryBeer & { name: string };

export type LibraryFind =
  | { kind: 'found'; beer: NamedBeer }
  // The names that fit as well as each other, best first by when last shown.
  | { kind: 'several'; names: string[] }
  | { kind: 'none' };

// Text as words: lower case, accents and punctuation taken off ("Scotty's" is
// "scottys"), and "-", "/" and "_" between words.
export const wordsOf = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[-–—_/]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .split(/\s+/)
    .filter(Boolean);

// Whether two words are one letter apart: one added, missing or changed.
const oneLetterApart = (one: string, other: string) => {
  const a = [...one];
  const b = [...other];

  if (Math.abs(a.length - b.length) > 1) {
    return false;
  }

  let same = 0;

  while (same < a.length && same < b.length && a[same] === b[same]) {
    same += 1;
  }

  const rest = (letters: string[], from: number) => letters.slice(from).join('');

  if (a.length === b.length) {
    return rest(a, same + 1) === rest(b, same + 1);
  }

  return a.length > b.length
    ? rest(a, same + 1) === rest(b, same)
    : rest(a, same) === rest(b, same + 1);
};

// The shortest word that may be one letter out.
const MIN_LOOSE_LENGTH = 4;

const isClose = (said: string, word: string) =>
  [...said].length >= MIN_LOOSE_LENGTH &&
  [...word].length >= MIN_LOOSE_LENGTH &&
  oneLetterApart(said, word);

type Score = {
  // The words said that match a word in the name, exactly or one letter out.
  matched: number;
  // Of those, the ones that match exactly.
  exact: number;
  // Whether every word of the name was said.
  whole: boolean;
};

// Each word of the name matches at most one word said, so "lager lagerr" matches
// Lager's one word once. The words said exactly take theirs first, then the
// ones a letter out take what's left.
const scoreName = (said: string[], name: string[]): Score => {
  const used = new Set<number>();
  // Takes the first word of the name not yet matched that passes the test.
  const take = (test: (word: string) => boolean) => {
    const index = name.findIndex((word, at) => !used.has(at) && test(word));

    if (index >= 0) {
      used.add(index);
    }

    return index >= 0;
  };
  const notExact = said.filter((word) => !take((each) => each === word));
  const exact = said.length - notExact.length;
  const close = notExact.filter((word) => take((each) => isClose(word, each))).length;

  return { matched: exact + close, exact, whole: used.size === name.length };
};

// Best first: more words matched, then more of them exactly, then a name said
// whole, as "lager" for a beer called Lager beside Berlin Lager.
const compare = (a: Score, b: Score) =>
  b.matched - a.matched || b.exact - a.exact || Number(b.whole) - Number(a.whole);

// The beer whose name best fits what was said, if at least half the words said
// match it, and no other name fits as well. beers are as mergeLibraries gives
// them, last shown first, so a name on several beers is found as its most
// recently shown one.
export const findInLibrary = (query: string, beers: LibraryBeer[]): LibraryFind => {
  const said = [...new Set(wordsOf(query))];
  // Each name once, however it's written
  const named = new Map<string, { beer: NamedBeer; words: string[] }>();

  for (const beer of beers) {
    const words = beer.name === null ? [] : wordsOf(beer.name);
    const key = words.join(' ');

    if (words.length > 0 && !named.has(key)) {
      named.set(key, { beer: beer as NamedBeer, words });
    }
  }

  const fits = [...named.values()]
    .map(({ beer, words }) => ({ beer, score: scoreName(said, words) }))
    .filter(({ score }) => score.matched > 0 && score.matched * 2 >= said.length)
    .sort((a, b) => compare(a.score, b.score));
  const best = fits[0];

  if (!best) {
    return { kind: 'none' };
  }

  const asGood = fits.filter(({ score }) => compare(score, best.score) === 0);

  return asGood.length > 1
    ? { kind: 'several', names: asGood.map(({ beer }) => beer.name) }
    : { kind: 'found', beer: best.beer };
};
