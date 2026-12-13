// The web app's lines of text (app/web/src/text-lines.ts), drawn in Node with
// the app's own fonts, as the service draws a beer's lines.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  abvLine,
  drawTextLines,
  fitLine,
  layoutLines,
  lineArea,
  LINE_FONTS,
  LINE_PALETTE,
  NO_LINE,
  textLinePixels,
  type TextLine,
} from '@chromeq/davbar-web/text-lines';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { beforeAll, describe, expect, it } from 'vitest';

import { composeBeer, decodeImage } from '../src/beer-picture.ts';
import { pageContext, registerFonts, webFontsDirectory } from '../src/canvas.ts';

const beerPng = fs.readFileSync(new URL('fixtures/beer.png', import.meta.url));

const line = (changes: Partial<TextLine> = {}): TextLine => ({
  text: 'Berlin',
  align: 'centre',
  y: 0,
  size: 48,
  font: 'Roboto',
  bold: true,
  colour: 'white',
  outline: 'black',
  thickness: 'normal',
  ...changes,
});

const context = (height = 400) => pageContext(createCanvas(400, height).getContext('2d'));

// Each colour's value in the tap's bytes, and how many pixels have it
const counts = (pixels: Uint8Array) => {
  const found = new Map<number, number>();

  for (const value of pixels) {
    found.set(value, (found.get(value) ?? 0) + 1);
  }

  return found;
};

// Where the pixels with a value are: their left, top, right and bottom, 400 wide.
const bounds = (pixels: Uint8Array, value: number) => {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;

  pixels.forEach((each, index) => {
    if (each === value) {
      const x = index % 400;
      const y = Math.floor(index / 400);
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  });

  return { left, top, right, bottom };
};

// How many pixels text leaves in a font, drawn in black on nothing.
const inkIn = (font: string, text = 'Hazy IPA 6.5% ABV') => {
  const drawing = createCanvas(800, 100).getContext('2d');

  drawing.font = font;
  drawing.textBaseline = 'middle';
  drawing.fillText(text, 10, 50);

  const { data } = drawing.getImageData(0, 0, 800, 100);
  let count = 0;

  for (let index = 3; index < data.length; index += 4) {
    count += Number(data[index]! >= 128);
  }

  return count;
};

beforeAll(() => {
  registerFonts(webFontsDirectory());
});

describe('lines of text, drawn in Node', () => {
  it("are only the line's own colours, with nothing in between at their edges", () => {
    const pixels = textLinePixels(context(), [line()], false);
    const found = counts(pixels);

    expect([...found.keys()].sort()).toEqual(
      [LINE_PALETTE.black.value, LINE_PALETTE.white.value, NO_LINE].sort()
    );
    // Letters and an outline round them
    expect(found.get(LINE_PALETTE.white.value)).toBeGreaterThan(500);
    expect(found.get(LINE_PALETTE.black.value)).toBeGreaterThan(500);
  });

  it('are mixed from the six in dots inside the same letters, in any other colour', () => {
    const white = counts(textLinePixels(context(), [line({ outline: null })], false));
    const orange = textLinePixels(context(), [line({ colour: '#ff8800', outline: null })], false);
    const found = counts(orange);
    const red = found.get(LINE_PALETTE.red.value)!;
    const yellow = found.get(LINE_PALETTE.yellow.value)!;

    // Red and yellow dots, and nothing between them and the picture at the edges
    expect([...found.keys()].sort()).toEqual(
      [LINE_PALETTE.red.value, LINE_PALETTE.yellow.value, NO_LINE].sort()
    );
    expect(red + yellow).toBe(white.get(LINE_PALETTE.white.value));
    expect(yellow / (red + yellow)).toBeCloseTo(136 / 255, 1);

    // An outline in another colour is mixed too, round the letters in theirs
    const outlined = counts(
      textLinePixels(context(), [line({ colour: 'black', outline: '#ff8800' })], false)
    );

    expect([...outlined.keys()].sort()).toEqual(
      [LINE_PALETTE.black.value, LINE_PALETTE.red.value, LINE_PALETTE.yellow.value, NO_LINE].sort()
    );
    expect(outlined.get(LINE_PALETTE.black.value)).toBe(white.get(LINE_PALETTE.white.value));
  });

  it('have a thin, normal or thick outline round the same letters', () => {
    const drawn = (thickness: TextLine['thickness']) =>
      counts(textLinePixels(context(), [line({ size: 64, thickness })], false));
    const thin = drawn('thin');
    const normal = drawn('normal');
    const thick = drawn('thick');
    const outline = (found: Map<number, number>) => found.get(LINE_PALETTE.black.value)!;
    const letters = (found: Map<number, number>) => found.get(LINE_PALETTE.white.value)!;

    // 3, 5 and 9 pixels each side at 64px: about 2,900, 4,400 and 6,600 pixels,
    // as a thick outline fills in between letters
    expect(outline(thin)).toBeLessThan(outline(normal) * 0.75);
    expect(outline(thick)).toBeGreaterThan(outline(normal) * 1.3);
    expect(letters(thin)).toBe(letters(normal));
    expect(letters(thick)).toBe(letters(normal));
  });

  it("keep a thick outline inside the case's window too", () => {
    const area = lineArea(false);
    const thick = { size: 64, thickness: 'thick' as const };
    const top = bounds(textLinePixels(context(), [line({ ...thick, align: 'left' })], false), 0x0);
    const bottom = bounds(
      textLinePixels(context(), [line({ ...thick, align: 'right', y: 1 })], false),
      0x0
    );

    expect(top.left).toBeGreaterThanOrEqual(area.left - 1);
    expect(top.top).toBeGreaterThanOrEqual(area.top - 1);
    expect(bottom.right).toBeLessThanOrEqual(area.right + 1);
    expect(bottom.bottom).toBeLessThanOrEqual(area.bottom + 1);
  });

  it("keep inside the case's window, at the top or the bottom, left or right", () => {
    const area = lineArea(false);
    const top = bounds(textLinePixels(context(), [line({ align: 'left' })], false), 0x0);
    const bottom = bounds(textLinePixels(context(), [line({ align: 'right', y: 1 })], false), 0x0);

    // Within a pixel or two of the area's edges, as the letters are smoothed
    expect(top.left).toBeGreaterThanOrEqual(area.left - 1);
    expect(top.left).toBeLessThanOrEqual(area.left + 3);
    expect(top.top).toBeGreaterThanOrEqual(area.top - 1);
    expect(top.top).toBeLessThanOrEqual(area.top + 2);
    expect(bottom.right).toBeLessThanOrEqual(area.right + 1);
    expect(bottom.right).toBeGreaterThanOrEqual(area.right - 3);
    expect(bottom.bottom).toBeLessThanOrEqual(area.bottom + 1);
    expect(bottom.bottom).toBeGreaterThanOrEqual(area.bottom - 2);
  });

  it('move from the edge they are aligned to by the spaces typed at their ends', () => {
    // Cousine's characters, spaces too, are each 0.6 of its size across.
    const space = 48 * 0.6;
    const drawn = (changes: Partial<TextLine>) =>
      bounds(
        textLinePixels(
          context(),
          [line({ font: 'Cousine', bold: false, colour: 'black', outline: null, ...changes })],
          false
        ),
        LINE_PALETTE.black.value
      );
    const left = drawn({ text: 'Lager', align: 'left' });
    const right = drawn({ text: 'Lager', align: 'right' });
    const centre = drawn({ text: 'Lager', align: 'centre' });

    expect(drawn({ text: '   Lager', align: 'left' }).left - left.left).toBeCloseTo(
      3 * space,
      -0.5
    );
    expect(right.right - drawn({ text: 'Lager  ', align: 'right' }).right).toBeCloseTo(
      2 * space,
      -0.5
    );
    expect(centre.left - drawn({ text: 'Lager  ', align: 'centre' }).left).toBeCloseTo(space, -0.5);
    // So the r of Lager can end under the r of Berliner: within a few pixels,
    // as the L and the B sit a little differently in their own room.
    const lager = drawn({ text: '   Lager', align: 'left' });
    const berliner = drawn({ text: 'Berliner', align: 'left' });

    expect(Math.abs(lager.right - berliner.right)).toBeLessThanOrEqual(3);
  });

  it('go in the bands of the whole screen, on a tap with no laser', () => {
    const pixels = textLinePixels(context(600), [abvLine(5.2)], true);

    expect(pixels.length).toBe(400 * 600);
    expect(bounds(pixels, LINE_PALETTE.black.value).bottom).toBeGreaterThan(560);
  });

  it('are black or white by the picture behind them when Auto, and the outline the other', () => {
    const dark = new Uint8ClampedArray(400 * 400 * 4);
    const light = new Uint8ClampedArray(400 * 400 * 4).fill(255);
    const colours = (lines: TextLine[], picture: Uint8ClampedArray, height = 400) =>
      [...counts(textLinePixels(context(height), lines, height > 400, picture)).keys()].sort();
    const autoLetters = line({ colour: 'auto', outline: null });
    const autoOutline = line({ colour: 'red', outline: 'auto' });
    const { black, white, red } = LINE_PALETTE;

    expect(colours([autoLetters], dark)).toEqual([white.value, NO_LINE].sort());
    expect(colours([autoLetters], light)).toEqual([black.value, NO_LINE].sort());
    expect(colours([autoOutline], dark)).toEqual([black.value, red.value, NO_LINE].sort());
    expect(colours([autoOutline], light)).toEqual([white.value, red.value, NO_LINE].sort());

    // On a tap with no laser, by the band behind it: dark above the square.
    const whole = new Uint8ClampedArray(400 * 600 * 4).fill(255).fill(0, 0, 400 * 100 * 4);

    expect(colours([autoLetters], whole, 600)).toEqual([white.value, NO_LINE].sort());
    expect(colours([{ ...autoLetters, y: 1 }], whole, 600)).toEqual([black.value, NO_LINE].sort());
  });

  it('go one over another in order, letters over outlines', () => {
    const under = line({ colour: 'red', outline: null });
    const over = line({ colour: 'blue', outline: null });
    const pixels = textLinePixels(context(), [under, over], false);

    expect(counts(pixels).get(LINE_PALETTE.red.value)).toBeUndefined();
    expect(counts(pixels).get(LINE_PALETTE.blue.value)).toBeGreaterThan(500);
  });

  it('go lower over higher where they meet, whatever order they are kept in', () => {
    const higher = line({ colour: 'red', outline: null });
    const lower = line({ colour: 'blue', outline: null, y: 0.04 });
    const keptHigherFirst = textLinePixels(context(), [higher, lower], false);

    expect(textLinePixels(context(), [lower, higher], false)).toEqual(keptHigherFirst);
    // None of the lower line is covered.
    expect(counts(keptHigherFirst).get(LINE_PALETTE.blue.value)).toBe(
      counts(textLinePixels(context(), [lower], false)).get(LINE_PALETTE.blue.value)
    );
  });

  it('are smaller to fit, when too wide for the window', () => {
    const wide = line({ text: 'Scotty’s Oatmeal Stout', size: 120 });
    const metrics = fitLine(context(), wide, lineArea(false));
    const drawn = bounds(textLinePixels(context(), [wide], false), LINE_PALETTE.black.value);

    expect(metrics.size).toBeLessThan(40);
    expect(metrics.size).toBeGreaterThan(20);
    expect(metrics.maxWidth).toBeUndefined();
    expect(drawn.left).toBeGreaterThanOrEqual(21);
    expect(drawn.right).toBeLessThanOrEqual(379);
  });

  it('are squeezed narrower when too wide even at the smallest size', () => {
    const wide = line({ text: 'W'.repeat(40), size: 120 });
    const metrics = fitLine(context(), wide, lineArea(false));
    const drawn = bounds(textLinePixels(context(), [wide], false), LINE_PALETTE.black.value);

    expect(metrics).toMatchObject({ size: 12, width: 356 - 4, maxWidth: expect.any(Number) });
    expect(drawn.left).toBeGreaterThanOrEqual(21);
    expect(drawn.right).toBeLessThanOrEqual(379);
  });

  it('keep every pixel of letters that reach past their own width, such as a J or a T', () => {
    const area = lineArea(false);

    for (const changes of [
      { text: 'J', align: 'left', outline: null },
      { text: 'T', align: 'right', outline: null },
      { text: 'JT', align: 'centre', outline: null },
      { text: 'Jolly', align: 'left', outline: 'black' },
      // Squeezed at the smallest size
      { text: 'W'.repeat(40), align: 'left', outline: null },
    ] as const) {
      // All black, as the tap's pixels are worked out: smoothing differs a
      // little by colour.
      const shown = [line({ font: 'Permanent Marker', size: 120, colour: 'black', ...changes })];
      // The line drawn on the whole canvas, and its pixels for the tap: the
      // same, so none is cut off.
      const whole = context();
      drawTextLines(whole, shown, false);
      const { data } = whole.getImageData(0, 0, 400, 400);
      const pixels = textLinePixels(context(), shown, false);
      const drawn = pixels.map((_, index) => (data[index * 4 + 3]! >= 128 ? 0x0 : NO_LINE));

      expect(counts(drawn).get(0x0)).toBeGreaterThan(0);
      expect(pixels).toEqual(drawn);

      const ink = bounds(pixels, 0x0);

      expect(ink.left).toBeGreaterThanOrEqual(area.left - 1);
      expect(ink.right).toBeLessThanOrEqual(area.right + 1);
    }
  });

  it('are bold or regular in Roboto, and in Permanent Marker', () => {
    const widthOf = (changes: Partial<TextLine>) =>
      layoutLines(context(), [line({ outline: null, ...changes })], false)[0]!.metrics.width;

    expect(widthOf({ bold: true })).toBeGreaterThan(widthOf({ bold: false }));
    expect(widthOf({ font: 'Permanent Marker' })).not.toBeCloseTo(widthOf({ bold: false }), 0);
  });

  it('are drawn in Gelasio and Cousine, regular and bold, as Fontsource made them', () => {
    const fonts = ['Gelasio', 'Cousine'];
    const weights = [400, 700];
    // The app's, measured first: the originals answer to their own names too.
    const ours = fonts.flatMap((font) =>
      weights.map((weight) => inkIn(`${weight} 40px "${font}"`))
    );

    // Each font is its own: none falls back to another.
    expect(new Set(LINE_FONTS.map((font) => inkIn(`40px "${font}"`))).size).toBe(LINE_FONTS.length);

    // The fonts before they were trimmed, under other names.
    for (const [file, family, weight] of [
      [
        '@fontsource-variable/gelasio/files/gelasio-latin-wght-normal.woff2',
        'Fontsource Gelasio',
        '400 700',
      ],
      ['@fontsource/cousine/files/cousine-latin-400-normal.woff2', 'Fontsource Cousine', '400'],
      ['@fontsource/cousine/files/cousine-latin-700-normal.woff2', 'Fontsource Cousine', '700'],
    ] as const) {
      GlobalFonts.registerFromPath(fileURLToPath(import.meta.resolve(file)), family, { weight });
    }

    expect(ours).toEqual(
      fonts.flatMap((font) => weights.map((weight) => inkIn(`${weight} 40px "Fontsource ${font}"`)))
    );

    for (const [regular, bold] of [ours.slice(0, 2), ours.slice(2)]) {
      expect(bold).toBeGreaterThan(regular! * 1.2);
    }
  });

  it("leave out a line that's still being typed", () => {
    const pixels = textLinePixels(context(), [line({ text: ' ' })], false);

    expect(counts(pixels).get(NO_LINE)).toBe(400 * 400);
  });
});

describe('a beer with lines', () => {
  it('has them on the picture the tap takes, never on the square the library keeps', async () => {
    const image = await decodeImage(beerPng);

    for (const wholeScreen of [false, true]) {
      const plain = composeBeer(image, wholeScreen);
      const lined = composeBeer(image, wholeScreen, [abvLine(5.2)]);

      expect(lined.square).toEqual(plain.square);
      expect(lined.bytes.length).toBe(plain.bytes.length);
      expect(lined.bytes).not.toEqual(plain.bytes);
    }
  });

  it('has its Auto ABV white on a dark picture and black on a light one', async () => {
    // How many of the tap's pixels have a value (2 a byte).
    const pixelsOf = (bytes: Uint8Array, value: number) =>
      [...bytes].reduce(
        (total, byte) => total + +(byte >> 4 === value) + +((byte & 0xf) === value),
        0
      );
    const filled = (colour: string) => {
      const canvas = createCanvas(400, 400);
      const fill = canvas.getContext('2d');

      fill.fillStyle = colour;
      fill.fillRect(0, 0, 400, 400);

      return canvas;
    };
    const lettersOnly = [{ ...abvLine(5.2), outline: null }];
    const { black, white } = LINE_PALETTE;

    for (const wholeScreen of [false, true]) {
      const dark = composeBeer(filled('#000'), wholeScreen, lettersOnly).bytes;
      const light = composeBeer(filled('#fff'), wholeScreen, lettersOnly).bytes;

      expect(pixelsOf(dark, white.value)).toBeGreaterThan(300);
      expect(pixelsOf(light, black.value)).toBeGreaterThan(300);
      // Only the letters are the other colour.
      expect(pixelsOf(dark, white.value)).toBe(pixelsOf(light, black.value));
    }
  });
});
