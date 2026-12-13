// An ABV as it's said, read into a number (docs/plans/2026-12-text-lines.md, The
// ABV). Whisper writes it as "5.2%", "5.2 percent", "5,2", "5 point 2", "five
// point two percent" or "4 and a half", sometimes with "ABV" or "alcohol" after
// it, and a full stop at the end.
import { MAX_ABV } from '@chromeq/davbar-web/text-lines';

const NUMBERS: Record<string, number> = {
  zero: 0,
  oh: 0,
  o: 0,
  nought: 0,
  nil: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
};

// What can come after a whole number: "and a half", and its quarters.
const PARTS: Record<string, number> = {
  'and a half': 0.5,
  'and a quarter': 0.25,
  'and three quarters': 0.75,
};

// The words said round the number that aren't part of it.
const AROUND = /%|per ?cent\b|\ba\.? ?b\.? ?v\b\.?|\balc(?:ohol)?\b|\bby volume\b/g;

const DIGITS = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

// A whole number said as digits or a word, or NaN.
const wholeNumber = (word: string) =>
  /^\d+$/.test(word) ? Number(word) : (NUMBERS[word] ?? Number.NaN);

// One digit said as a digit or a word ("two", "oh"), or NaN.
const digit = (word: string) => {
  const value = wholeNumber(word);

  return value >= 0 && value <= 9 ? value : Number.NaN;
};

// The number said, as read from its words, or NaN.
const numberOf = (text: string) => {
  if (DIGITS.test(text)) {
    return Number(text);
  }

  const [whole = '', ...rest] = text.split(' ');
  const value = wholeNumber(whole);
  const after = rest.join(' ');

  if (after === '') {
    return value;
  }

  if (after in PARTS) {
    return value + PARTS[after]!;
  }

  // "point two", "point 2", "point two five" or "point 25": each a digit after the
  // point.
  if (rest[0] === 'point' && rest.length > 1) {
    const decimals = rest.slice(1).flatMap((word) => (/^\d+$/.test(word) ? [...word] : [word]));
    const fraction = decimals.map(digit);

    return fraction.some(Number.isNaN) ? Number.NaN : value + Number(`0.${fraction.join('')}`);
  }

  return Number.NaN;
};

// The ABV said, rounded to one decimal, or null if it can't be read or is over
// MAX_ABV.
export const readAbv = (said: string): number | null => {
  const text = said
    .toLowerCase()
    .replace(AROUND, ' ')
    // "5,2" as written in much of Europe, and "five-point-two"
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/(?<=[\p{L}\p{N}])[-–—](?=[\p{L}\p{N}])/gu, ' ')
    .replace(/[\s.,!?;:]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (text === '') {
    return null;
  }

  const value = numberOf(text);

  return Number.isFinite(value) && value >= 0 && value <= MAX_ABV
    ? Math.round(value * 10) / 10
    : null;
};
