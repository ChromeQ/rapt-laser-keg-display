import { SPECTRA6_PALETTE } from '@chromeq/davbar-spectra6';
import { describe, expect, it } from 'vitest';

import {
  abvLine,
  abvLineY,
  abvOf,
  formatAbv,
  LINE_PALETTE,
  LINE_Y_STEP,
  draggedLineY,
  lineArea,
  lineAtPoint,
  lineColours,
  lineFont,
  linePaint,
  linesInOrder,
  linesText,
  lineTextProblem,
  MAX_LINES_BYTES,
  mixedValues,
  newTextLine,
  NO_LINE,
  outlineWidth,
  outlineWidthFor,
  paintHex,
  placeLine,
  readTextLines,
  sameLines,
  settleLines,
  sliderLineY,
  snapLineY,
  stampTextLines,
  tidyLineText,
  usableLines,
  withAbv,
  type TextLine,
} from './text-lines';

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

describe('a line of text', () => {
  it('keeps the spaces at its ends, with tabs and line breaks made spaces', () => {
    expect(tidyLineText('  Berlin\tLager \n')).toBe('  Berlin Lager  ');
    expect(tidyLineText('Berlin\r\nLager')).toBe('Berlin  Lager');
  });

  it('has 1 to 40 characters, counting an emoji or accent as one', () => {
    expect(lineTextProblem('   ', 'Roboto')).toBe('Write something, or delete the line.');
    expect(lineTextProblem('a'.repeat(40), 'Roboto')).toBeNull();
    // Spaces at the ends count: they take room as letters would.
    expect(lineTextProblem(`  ${'a'.repeat(38)}`, 'Roboto')).toBeNull();
    expect(lineTextProblem(`${'a'.repeat(40)} `, 'Roboto')).toBe(
      'A line is at most 40 characters.'
    );
    expect(lineTextProblem('a'.repeat(41), 'Roboto')).toBe('A line is at most 40 characters.');
    expect(lineTextProblem('ä'.repeat(40), 'Roboto')).toBeNull();
  });

  it("has only the characters its font has, as the voice service draws it with the app's fonts", () => {
    expect(lineTextProblem('Märzen 5.2% · 20°', 'Roboto')).toBeNull();
    expect(lineTextProblem('Märzen', 'Permanent Marker')).toBe('Permanent Marker has no “ä”.');
    expect(lineTextProblem('Hazy IPA 6.5%', 'Permanent Marker')).toBeNull();
    expect(lineTextProblem('Beer 🍺', 'Roboto')).toBe('Roboto has no “🍺”.');

    for (const font of ['Roboto', 'Gelasio', 'Cousine'] as const) {
      expect(lineTextProblem('Märzen 5.2% · 20° – “Crisp” …', font)).toBeNull();
      // Not in the fonts as built, so it would be drawn in another font.
      expect(lineTextProblem('5‰', font)).toBe(`${font} has no “‰”.`);
    }
  });

  it('is bold in every font but Permanent Marker, which has one weight', () => {
    expect(lineFont(line(), 48)).toBe('700 48px "Roboto"');
    expect(lineFont(line({ bold: false }), 30)).toBe('400 30px "Roboto"');
    expect(lineFont(line({ font: 'Gelasio' }), 48)).toBe('700 48px "Gelasio"');
    expect(lineFont(line({ font: 'Cousine', bold: false }), 48)).toBe('400 48px "Cousine"');
    expect(lineFont(line({ font: 'Cousine' }), 48)).toBe('700 48px "Cousine"');
    expect(lineFont(line({ font: 'Permanent Marker' }), 48)).toBe('400 48px "Permanent Marker"');
  });

  it("is in one of the screen's six colours, as the tap's bytes give them", () => {
    for (const { r, g, b, value } of SPECTRA6_PALETTE) {
      const hex = `#${[r, g, b].map((part) => part.toString(16).padStart(2, '0')).join('')}`;

      expect(Object.values(LINE_PALETTE)).toContainEqual({ hex, value });
    }

    expect(LINE_PALETTE.white).toEqual({ hex: '#ffffff', value: 0x1 });
    expect(LINE_PALETTE.blue).toEqual({ hex: '#0000ff', value: 0x5 });
  });

  it('has an outline about a twelfth of its size, and at least 2 pixels', () => {
    expect(outlineWidth(line(), 48)).toBe(4);
    expect(outlineWidth(line(), 12)).toBe(2);
    expect(outlineWidth(line(), 36)).toBe(3);
    expect(outlineWidth(line({ outline: null }), 48)).toBe(0);
    expect(outlineWidth(line({ outline: null, thickness: 'thick' }), 48)).toBe(0);
    expect(outlineWidthFor(48, 'normal')).toBe(4);
  });

  it('has a thin outline about a twentieth of its size, and a thick one a seventh', () => {
    expect(outlineWidth(line({ thickness: 'thin' }), 64)).toBe(3);
    expect(outlineWidth(line(), 64)).toBe(5);
    expect(outlineWidth(line({ thickness: 'thick' }), 64)).toBe(9);
    expect(outlineWidthFor(120, 'thin')).toBe(6);
    expect(outlineWidthFor(120, 'thick')).toBe(17);
  });

  it('has a thin outline of at least 2 pixels, and a thick one always wider than normal', () => {
    for (let size = 12; size <= 120; size++) {
      const thin = outlineWidthFor(size, 'thin');
      const normal = outlineWidthFor(size, 'normal');
      const thick = outlineWidthFor(size, 'thick');

      expect(thin).toBeGreaterThanOrEqual(2);
      expect(thin).toBeLessThanOrEqual(normal);
      expect(thick).toBeGreaterThan(normal);
    }

    // Small letters' thin is their normal.
    expect(outlineWidthFor(12, 'thin')).toBe(2);
    expect(outlineWidthFor(12, 'normal')).toBe(2);
    expect(outlineWidthFor(12, 'thick')).toBe(3);
    expect(outlineWidthFor(36, 'thin')).toBe(2);
    expect(outlineWidthFor(36, 'thick')).toBe(5);
  });
});

describe("a beer's lines, as the tap keeps them", () => {
  it('are read back as they were sent', () => {
    const lines = [
      line({ thickness: 'thick' }),
      line({ text: 'Lager', y: 1, font: 'Permanent Marker', outline: null, thickness: 'thin' }),
    ];
    const text = linesText(lines);

    expect(text).not.toBeNull();
    expect(readTextLines(JSON.parse(text!))).toEqual(lines);
    expect(sameLines(readTextLines(JSON.parse(text!)), lines)).toBe(true);
  });

  it('keep their places to a thousandth, and leave out those still being typed', () => {
    const text = linesText([line({ y: 0.123456 }), line({ text: '  ' })]);

    expect(JSON.parse(text!)).toEqual([{ ...line(), y: 0.123 }]);
    expect(usableLines([line({ text: '' }), line()])).toEqual([line()]);
  });

  it('have a normal outline when kept from before there was a choice', () => {
    const before: Record<string, unknown> = { ...line() };

    delete before.thickness;

    expect(readTextLines([before])).toEqual([line({ thickness: 'normal' })]);
  });

  it('are none when there are none', () => {
    expect(linesText([])).toBe('[]');
    expect(readTextLines([])).toEqual([]);
    expect(readTextLines(null)).toEqual([]);
    expect(readTextLines({ text: 'Lager' })).toEqual([]);
  });

  it('leave out a line that breaks the rules, keeping the rest', () => {
    const good = line();
    const broken = [
      { ...good, text: 'a'.repeat(41) },
      { ...good, text: 'Märzen', font: 'Permanent Marker' },
      { ...good, align: 'middle' },
      { ...good, y: 1.5 },
      { ...good, y: -0.1 },
      { ...good, y: '0' },
      { ...good, size: 11 },
      { ...good, size: 121 },
      { ...good, size: 20.5 },
      { ...good, font: 'Georgia' },
      { ...good, bold: 'yes' },
      { ...good, colour: 'orange' },
      { ...good, colour: '#fff' },
      { ...good, colour: '#ff88001' },
      { ...good, colour: 'ff8800' },
      { ...good, outline: 'pink' },
      { ...good, outline: '#12345g' },
      { ...good, colour: 'Auto' },
      { ...good, outline: 'automatic' },
      { ...good, thickness: 'medium' },
      { ...good, thickness: 2 },
      { ...good, thickness: null },
      'Lager',
      null,
    ];

    expect(readTextLines([...broken, good])).toEqual([good]);
  });

  it('are kept top to bottom, whatever order they were added in', () => {
    const lager = line({ text: 'Lager', y: 1 });
    const berlin = line({ text: 'Berlin', y: 0 });

    expect(JSON.parse(linesText([lager, berlin])!)).toEqual([berlin, lager]);
  });

  it('keep Auto colours and outlines', () => {
    const lines = [line({ colour: 'auto', outline: 'auto' }), line({ outline: 'auto' })];

    expect(readTextLines(JSON.parse(linesText(lines)!))).toEqual(lines);
  });

  it('keep any other colour, as #rrggbb in small letters', () => {
    const lines = [line({ colour: '#ff8800', outline: '#1e90ff' }), line({ outline: null })];

    expect(readTextLines(JSON.parse(linesText(lines)!))).toEqual(lines);
    expect(readTextLines([{ ...line(), colour: '#FF8800', outline: '#0000FF' }])).toEqual([
      line({ colour: '#ff8800', outline: 'blue' }),
    ]);
  });

  it('keep the spaces at the ends of a line, which move it', () => {
    const spaced = [line({ text: '   Lager ' })];

    expect(readTextLines(JSON.parse(linesText(spaced)!))).toEqual(spaced);
    expect(readTextLines([{ ...line(), text: '\tBerlin' }])).toEqual([line({ text: ' Berlin' })]);
  });

  it('are at most 4 KB as JSON, about 25 lines', () => {
    const long = line({ text: 'Ä'.repeat(40) });
    const many = (count: number) => Array.from({ length: count }, () => long);

    // 19 of the longest lines, each 80 bytes of letters.
    expect(linesText(many(19))).not.toBeNull();
    expect(new TextEncoder().encode(linesText(many(19))!).length).toBeLessThanOrEqual(
      MAX_LINES_BYTES
    );
    expect(linesText(many(20))).toBeNull();
    // 24 lines of 40 plain letters.
    expect(
      linesText(Array.from({ length: 24 }, () => line({ text: 'a'.repeat(40) })))
    ).not.toBeNull();
  });
});

describe('where a line goes', () => {
  // Measured letters: 100 wide from where they're drawn, 30 above the baseline
  // and 10 below
  const metrics = {
    size: 40,
    width: 100,
    before: 0,
    ascent: 30,
    descent: 10,
    leading: 0,
    trailing: 0,
  };
  const plain = { outline: null, thickness: 'normal' as const };

  it("keeps inside what the case's window shows, 8 pixels in", () => {
    // The frame hides 14 pixels at the sides and 9 at the top; the square's bottom
    // meets the strip.
    expect(lineArea(false)).toEqual({ left: 22, top: 17, right: 378, bottom: 392 });
    // With no laser, the picture is the whole screen.
    expect(lineArea(true)).toEqual({ left: 22, top: 17, right: 378, bottom: 583 });
  });

  it('goes at the top at 0, at the bottom at 1, and in proportion between', () => {
    const area = lineArea(false);

    expect(placeLine({ ...plain, align: 'centre', y: 0 }, metrics, area).box).toEqual({
      left: 150,
      top: 17,
      right: 250,
      bottom: 57,
    });
    expect(placeLine({ ...plain, align: 'centre', y: 1 }, metrics, area).box.bottom).toBe(392);
    expect(placeLine({ ...plain, align: 'centre', y: 0.5 }, metrics, area).box.top).toBe(
      17 + (392 - 17 - 40) / 2
    );
    expect(placeLine({ ...plain, align: 'centre', y: 1 }, metrics, area).baseline).toBe(382);
  });

  it('goes at the left, the middle or the right', () => {
    const area = lineArea(false);
    const at = (align: TextLine['align']) => placeLine({ ...plain, align, y: 0 }, metrics, area);

    // Drawn from the left of the letters, whatever the align
    expect(at('left')).toMatchObject({ x: 22, box: { left: 22, right: 122 } });
    expect(at('centre')).toMatchObject({ x: 150, box: { left: 150, right: 250 } });
    expect(at('right')).toMatchObject({ x: 278, box: { left: 278, right: 378 } });
  });

  it('keeps letters that reach past where they are drawn from inside, such as a J', () => {
    const area = lineArea(false);
    // The J's hook 8 pixels left of where it's drawn from, and a T reaching 6
    // pixels right of its own width
    const hooked = { ...metrics, width: 114, before: 8 };
    const at = (align: TextLine['align']) => placeLine({ ...plain, align, y: 0 }, hooked, area);

    expect(at('left')).toMatchObject({ x: 30, box: { left: 22, right: 136 } });
    expect(at('right')).toMatchObject({ x: 272, box: { left: 264, right: 378 } });
    // Letters starting right of where they're drawn from: drawn from further left
    expect(placeLine({ ...plain, align: 'left', y: 0 }, { ...metrics, before: -3 }, area).x).toBe(
      19
    );
  });

  it('keeps its outline inside too', () => {
    const area = lineArea(false);
    // 3 pixels of outline at 40px
    const outlined = { outline: 'black' as const, thickness: 'normal' as const, y: 1 };

    expect(placeLine({ ...outlined, align: 'left' }, metrics, area)).toEqual({
      x: 25,
      baseline: 392 - 3 - 10,
      box: { left: 22, top: 392 - 46, right: 128, bottom: 392 },
      letters: { left: 22, top: 392 - 46, right: 128, bottom: 392 },
    });
    // Its box from 378 - 106 = 272; the letters 3 pixels in
    expect(placeLine({ ...outlined, align: 'right' }, metrics, area).x).toBe(275);
  });

  it('keeps room for the spaces typed before and after its letters', () => {
    const area = lineArea(false);
    // 3 spaces before the letters, 12 pixels each, and 2 after
    const spaced = { ...metrics, leading: 36, trailing: 24 };
    const at = (align: TextLine['align']) => placeLine({ ...plain, align, y: 0 }, spaced, area);

    // The letters moved in from the left by the spaces before them
    expect(at('left')).toMatchObject({
      x: 58,
      box: { left: 22, right: 182 },
      letters: { left: 58, right: 158 },
    });
    // and from the right by those after them
    expect(at('right')).toMatchObject({
      x: 254,
      box: { left: 218, right: 378 },
      letters: { left: 254, right: 354 },
    });
    // and in the middle, by half the difference
    expect(at('centre').x).toBe(150 + (36 - 24) / 2);
  });

  it('keeps its place in proportion on the whole screen', () => {
    const square = placeLine({ ...plain, align: 'centre', y: 1 }, metrics, lineArea(false));
    const whole = placeLine({ ...plain, align: 'centre', y: 1 }, metrics, lineArea(true));

    expect(whole.box.bottom - square.box.bottom).toBe(583 - 392);
  });
});

describe("putting lines over the tap's bytes", () => {
  it('sets the pixels the lines cover, two to a byte, the left in the high half', () => {
    // A 4-pixel picture, all white (0x1)
    const bytes = new Uint8Array([0x11, 0x11]);
    const pixels = new Uint8Array([0x0, NO_LINE, NO_LINE, 0x3]);

    expect([...stampTextLines(bytes, pixels)]).toEqual([0x01, 0x13]);
  });

  it('turns away pixels of another size', () => {
    expect(() => stampTextLines(new Uint8Array(2), new Uint8Array(3))).toThrow();
  });
});

describe('the order of the lines', () => {
  const top = line({ text: 'Top', y: 0 });
  const middle = line({ text: 'Middle', y: 0.5 });
  const bottom = line({ text: 'Bottom', y: 1 });

  it('is top to bottom, lines at the same place keeping theirs', () => {
    const alsoTop = line({ text: 'Also top', y: 0 });

    expect(linesInOrder([bottom, top, middle, alsoTop])).toEqual([top, alsoTop, middle, bottom]);
  });

  it('is put back once a line is let go, the same one open', () => {
    // The middle line, open, was dragged to the top.
    const moved = { ...middle, y: 0 };
    const settled = settleLines({ lines: [top, bottom, moved], open: 2 });

    expect(settled.lines.map((each) => each.text)).toEqual(['Top', 'Middle', 'Bottom']);
    expect(settled.open).toBe(1);
    expect(settleLines({ lines: [bottom, top], open: null })).toEqual({
      lines: [top, bottom],
      open: null,
    });
  });

  it('leaves lines already in order as they are', () => {
    const state = { lines: [top, middle, bottom], open: 1 };

    expect(settleLines(state)).toBe(state);
  });
});

describe('colours other than the six', () => {
  it('are kept as #rrggbb, but the six by name, so they stay clean', () => {
    expect(linePaint('#FF8800')).toBe('#ff8800');
    expect(linePaint('#ffffff')).toBe('white');
    expect(linePaint('#FFFF00')).toBe('yellow');
    expect(linePaint('#00ff00')).toBe('green');
    expect(linePaint('red')).toBe('red');
    expect(linePaint('auto')).toBe('auto');
    expect(linePaint('orange')).toBeNull();
    expect(linePaint('#f80')).toBeNull();
    expect(linePaint(null)).toBeNull();
    expect(paintHex('red')).toBe('#ff0000');
    expect(paintHex('#ff8800')).toBe('#ff8800');
  });

  it('are mixed from the six in dots, as the screen mixes them', () => {
    const orange = mixedValues('#ff8800', 400);
    const found = new Map<number, number>();

    for (const value of orange) {
      found.set(value, (found.get(value) ?? 0) + 1);
    }

    // Halfway between red and yellow: 136 of yellow's 255 green.
    expect([...found.keys()].sort()).toEqual(
      [LINE_PALETTE.red.value, LINE_PALETTE.yellow.value].sort()
    );
    expect(found.get(LINE_PALETTE.yellow.value)! / orange.length).toBeCloseTo(136 / 255, 1);
  });

  it('are one of the six all over when they are one, on the square or the whole screen', () => {
    expect(new Set(mixedValues('#0000ff', 400))).toEqual(new Set([LINE_PALETTE.blue.value]));
    expect(mixedValues('#0000ff', 600)).toHaveLength(400 * 600);
  });

  it('are worked out once while they are being used', () => {
    expect(mixedValues('#336699', 400)).toBe(mixedValues('#336699', 400));
  });
});

describe('Auto colours', () => {
  // A picture of one grey, as composed: the square, or the whole screen.
  const picture = (grey: number, height = 400) =>
    new Uint8ClampedArray(400 * height * 4).fill(grey);
  const box = { left: 100, top: 300, right: 300, bottom: 350 };
  const auto = { colour: 'auto', outline: 'auto' } as const;

  it('are black outlined white on a light picture, and white outlined black on a dark one', () => {
    expect(lineColours(auto, box, picture(255), false)).toEqual({
      colour: 'black',
      outline: 'white',
    });
    expect(lineColours(auto, box, picture(0), false)).toEqual({
      colour: 'white',
      outline: 'black',
    });
  });

  it('change at the grey where black and white stand out as much as each other', () => {
    // #767676 gives black letters a contrast of 4.62 and white 4.54; #757575,
    // black 4.56 and white 4.61.
    expect(lineColours(auto, box, picture(0x76), false).colour).toBe('black');
    expect(lineColours(auto, box, picture(0x75), false).colour).toBe('white');
  });

  it('are as if the picture were light when there is none', () => {
    expect(lineColours(auto, box, null, false)).toEqual({ colour: 'black', outline: 'white' });
  });

  it('leave the six colours as they are, and go with any of them', () => {
    const dark = picture(0);

    expect(lineColours({ colour: 'red', outline: 'auto' }, box, dark, false)).toEqual({
      colour: 'red',
      outline: 'black',
    });
    expect(lineColours({ colour: 'auto', outline: null }, box, dark, false)).toEqual({
      colour: 'white',
      outline: null,
    });
    expect(lineColours({ colour: 'blue', outline: 'yellow' }, box, dark, false)).toEqual({
      colour: 'blue',
      outline: 'yellow',
    });
    expect(lineColours({ colour: '#ff8800', outline: 'auto' }, box, dark, false)).toEqual({
      colour: '#ff8800',
      outline: 'black',
    });
    expect(lineColours({ colour: 'auto', outline: '#1e90ff' }, box, dark, false)).toEqual({
      colour: 'white',
      outline: '#1e90ff',
    });
  });

  it('go by only the picture behind the line', () => {
    // Light above the middle, dark below it.
    const half = picture(255).fill(0, 400 * 200 * 4);

    expect(lineColours(auto, { ...box, top: 10, bottom: 60 }, half, false).colour).toBe('black');
    expect(lineColours(auto, box, half, false).colour).toBe('white');
  });

  it('go by the whole screen on a tap with no laser, bands and all', () => {
    // Dark in the band above the square.
    const whole = picture(255, 600).fill(0, 0, 400 * 100 * 4);

    expect(lineColours(auto, { ...box, top: 20, bottom: 70 }, whole, true).colour).toBe('white');
    expect(lineColours(auto, box, whole, true).colour).toBe('black');
  });

  it('count only the part of a line on the picture, and are as if light with none on it', () => {
    const dark = picture(0);

    expect(
      lineColours(auto, { left: -50, top: 380, right: 100, bottom: 450 }, dark, false)
    ).toEqual({ colour: 'white', outline: 'black' });
    expect(lineColours(auto, { ...box, top: 410, bottom: 450 }, dark, false).colour).toBe('black');
  });

  it("turn away a picture that isn't the layout's size", () => {
    expect(() => lineColours(auto, box, picture(0, 600), false)).toThrow();
    expect(() => lineColours(auto, box, picture(0), true)).toThrow();
  });
});

describe('the ABV', () => {
  it('is written with one decimal, as decals do', () => {
    expect(formatAbv(5)).toBe('5.0%');
    expect(formatAbv(5.2)).toBe('5.2%');
    expect(formatAbv(4.75)).toBe('4.8%');
    expect(formatAbv(0)).toBe('0.0%');
    expect(formatAbv(12.04)).toBe('12.0%');
  });

  it('goes at the bottom, in the middle, bold, Auto with an Auto outline', () => {
    expect(abvLine(5.2)).toEqual({
      text: '5.2% ABV',
      align: 'centre',
      y: 1,
      size: 36,
      font: 'Roboto',
      bold: true,
      colour: 'auto',
      outline: 'auto',
      thickness: 'normal',
    });
  });

  it('is added when no line has one', () => {
    const lines = [line(), line({ text: 'Lager', y: 0.5 })];

    expect(withAbv(lines, 5.2)).toEqual([...lines, abvLine(5.2)]);
    expect(withAbv([], 4)).toEqual([abvLine(4)]);
  });

  it('changes the first line with a number and %, keeping the rest of it and its look', () => {
    const lines = [
      line(),
      line({ text: 'Alc 4.8 % vol', colour: 'yellow', align: 'right' }),
      line({ text: 'Was 6%' }),
    ];
    const changed = withAbv(lines, 5.25);

    expect(changed[1]).toEqual({ ...lines[1], text: 'Alc 5.3% vol' });
    expect(changed[0]).toBe(lines[0]);
    expect(changed[2]).toBe(lines[2]);
    expect(withAbv([line({ text: 'ABV 5%' })], 6)[0]!.text).toBe('ABV 6.0%');
    expect(withAbv([line({ text: '5,2%' })], 6)[0]!.text).toBe('6.0%');
  });

  it('goes just above a line already at the bottom, such as the beer name', () => {
    const lager = line({ text: 'Lager', y: 1, size: 48 });
    const [, added] = withAbv([lager], 5.2);
    const area = lineArea(false);
    // Lager's box: 48 * 0.95 + 4 * 2 = 53.6 tall, at the bottom
    const lagerTop = area.bottom - 53.6;
    // The ABV line's: 36 * 0.95 + 3 * 2 = 40.2 tall
    const abvBottom = area.top + added!.y * (area.bottom - area.top - 40.2) + 40.2;

    expect(added!.text).toBe('5.2% ABV');
    expect(abvBottom).toBeLessThanOrEqual(lagerTop - 5);
    expect(abvBottom).toBeGreaterThan(lagerTop - 8);
    // In proportion on the whole screen, where there's more room
    expect(withAbv([lager], 5.2, true)[1]!.y).toBeGreaterThan(added!.y);
  });

  it('goes at the bottom when only lines higher up are there', () => {
    expect(abvLineY([line({ y: 0 }), line({ y: 0.5 })], false)).toBe(1);
    expect(abvLineY([line({ y: 1, text: '' })], false)).toBe(1);
  });

  it("isn't found in a line still being typed", () => {
    expect(withAbv([line({ text: '' })], 5)).toHaveLength(2);
  });

  it('takes the ABV line on its own when the number would make it too long', () => {
    const full = line({ text: `5% ${'x'.repeat(37)}` });

    expect(withAbv([full], 5.5)[0]!.text).toBe('5.5% ABV');
  });

  it('is said as the lines show it', () => {
    expect(abvOf([line(), line({ text: '5.2% ABV' })])).toBe('5.2%');
    expect(abvOf([line({ text: 'ABV 5,5 %' })])).toBe('5.5%');
    expect(abvOf([line()])).toBeNull();
  });
});

describe('placing lines in the web app', () => {
  it('starts a new line in the first free place: top, bottom, middle, then the quarters', () => {
    const at = (...ys: number[]) => newTextLine(ys.map((y) => line({ y }))).y;

    expect(newTextLine([])).toMatchObject({
      text: '',
      align: 'centre',
      y: 0,
      colour: 'auto',
      outline: 'auto',
    });
    expect(at(0)).toBe(1);
    // After the ABV line, at the bottom
    expect(at(1)).toBe(0);
    expect(at(0, 1)).toBe(0.5);
    expect(at(0.05, 0.95, 0.45)).toBe(0.25);
    expect(at(0, 1, 0.5, 0.25, 0.75)).toBe(0.5);
  });

  it('goes in the middle first with no image, where the words are the picture', () => {
    const at = (...ys: number[]) =>
      newTextLine(
        ys.map((y) => line({ y })),
        true
      ).y;

    expect(newTextLine([], true).y).toBe(0.5);
    expect(at(0.5)).toBe(0.25);
    expect(at(0.5, 0.25)).toBe(0.75);
    expect(at(0.5, 0.25, 0.75)).toBe(0);
    expect(at(0.5, 0.25, 0.75, 0)).toBe(1);
  });

  it('snaps to the top, middle and bottom', () => {
    expect(snapLineY(0.015)).toBe(0);
    expect(snapLineY(0.51)).toBe(0.5);
    expect(snapLineY(0.99)).toBe(1);
    expect(snapLineY(0.3333)).toBe(0.333);
    expect(snapLineY(-0.2)).toBe(0);
    expect(snapLineY(1.4)).toBe(1);
  });

  it('snaps only when the slider is dragged, so the arrow keys move a line off the top, middle and bottom', () => {
    for (const mark of [0, 0.5, 1]) {
      const step = mark === 1 ? -LINE_Y_STEP : LINE_Y_STEP;

      expect(sliderLineY(mark + step, false)).toBe(Math.round((mark + step) * 1000) / 1000);
      expect(sliderLineY(mark + step, true)).toBe(mark);
    }

    expect(sliderLineY(0.3333, false)).toBe(0.333);
    expect(sliderLineY(1.2, false)).toBe(1);
  });

  it('moves a dragged line by the pixels it was dragged, in proportion', () => {
    // A 40-pixel line in the square's 375 pixels of room: 335 to move in
    const box = { left: 150, top: 17, right: 250, bottom: 57 };

    expect(draggedLineY(0, box, 167.5, false)).toBe(0.5);
    expect(draggedLineY(0.5, box, 1000, false)).toBe(1);
    expect(draggedLineY(0.5, box, -100, false)).toBe(0.201);
  });

  it('finds the line under the pointer, the one drawn on top first', () => {
    const laid = [
      { line: { y: 0 }, place: { box: { left: 0, top: 0, right: 100, bottom: 50 } } },
      null,
      { line: { y: 0.1 }, place: { box: { left: 50, top: 20, right: 150, bottom: 70 } } },
    ] as Parameters<typeof lineAtPoint>[0];

    expect(lineAtPoint(laid, 60, 30)).toBe(2);
    expect(lineAtPoint(laid, 10, 10)).toBe(0);
    expect(lineAtPoint(laid, 103, 10)).toBe(0);
    expect(lineAtPoint(laid, 300, 300)).toBe(-1);
  });

  it('finds the lower of two lines that meet, whatever their order, and the last at one place', () => {
    const box = { left: 0, top: 0, right: 100, bottom: 50 };
    const lowerFirst = [
      { line: { y: 0.1 }, place: { box } },
      { line: { y: 0 }, place: { box } },
    ] as Parameters<typeof lineAtPoint>[0];
    const samePlace = [
      { line: { y: 0 }, place: { box } },
      { line: { y: 0 }, place: { box } },
    ] as Parameters<typeof lineAtPoint>[0];

    expect(lineAtPoint(lowerFirst, 10, 10)).toBe(0);
    expect(lineAtPoint(samePlace, 10, 10)).toBe(1);
  });
});
