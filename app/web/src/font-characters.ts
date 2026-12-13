// The characters built into the pages' Roboto, Gelasio and Cousine (pnpm
// fonts:subset), which all three have: ASCII; Latin-1, for accented letters and
// signs such as ° · ×, but the invisible soft hyphen, which Gelasio hasn't; the
// common punctuation, such as dashes, curly quotes, the bullet and …; and the
// euro, trade mark and minus signs. Anything else falls back to the browser's own
// font. Lines of text over a beer may use only these, as the voice service draws
// them again with the same fonts (text-lines.ts).
const range = (first: number, last: number) =>
  String.fromCodePoint(...Array.from({ length: last - first + 1 }, (_, index) => first + index));

export const textCharacters = [
  range(0x20, 0x7e),
  range(0xa0, 0xac),
  range(0xae, 0xff),
  '–—‘’‚“”„•…′″‹›',
  '€™−',
].join('');
