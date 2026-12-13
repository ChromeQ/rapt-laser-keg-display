// The fonts built into the pages, as made by pnpm fonts:subset: each has every
// character the lines' rules let it draw, so the browser and the voice service
// never draw one in another font.
import fs from 'node:fs';

import { create, type Font } from 'fontkit';
import { describe, expect, it } from 'vitest';

import { textCharacters } from './font-characters';
import { chalkCharacters } from './keg-line-rules';

const fontFile = (file: string) =>
  create(fs.readFileSync(new URL(`fonts/${file}`, import.meta.url))) as Font;

const missingIn = (font: Font, characters: string) =>
  [...characters].filter((character) => !font.hasGlyphForCodePoint(character.codePointAt(0)!));

describe('the built-in fonts', () => {
  it.each([
    ['roboto.woff2', 'Roboto', textCharacters],
    ['gelasio.woff2', 'Gelasio', textCharacters],
    ['cousine.woff2', 'Cousine', textCharacters],
    ['cousine-bold.woff2', 'Cousine', textCharacters],
    ['permanent-marker.woff2', 'Permanent Marker', chalkCharacters],
  ])('%s is %s, with every character its lines may have', (file, family, characters) => {
    const font = fontFile(file);

    expect(font.familyName).toBe(family);
    expect(missingIn(font, characters)).toEqual([]);
  });

  it('keeps bold in the variable fonts', () => {
    for (const file of ['roboto.woff2', 'gelasio.woff2']) {
      expect(fontFile(file).variationAxes.wght).toMatchObject({ min: 400, max: 700 });
    }
  });
});
