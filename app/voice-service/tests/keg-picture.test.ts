import { fileURLToPath } from 'node:url';

import { KEG_STATES, type KegState } from '@chromeq/davbar-web/keg-states';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { beforeAll, describe, expect, it } from 'vitest';

import { registerFonts, webFontsDirectory } from '../src/canvas.ts';
import { chooseKegLine, drawKegPicture, kegDate } from '../src/keg-picture.ts';

// Roboto Bold as a separate, static font, to check the variable one's weight
// against.
const staticRobotoBold = fileURLToPath(
  import.meta.resolve('@fontsource/roboto/files/roboto-latin-700-normal.woff2')
);

const date = new Date(2026, 10, 9, 12);
const lines: Record<KegState, string> = { empty: 'Tapped out', ready: 'Coming soon' };

const layouts = [
  { name: 'the square', wholeScreen: false, height: 400, bytes: 80_000 },
  { name: 'the whole screen', wholeScreen: true, height: 600, bytes: 120_000 },
];

const cases = KEG_STATES.flatMap((state) => layouts.map((layout) => ({ state, ...layout })));

// How many pixels the panel shows in a colour, by its value in the tap's bytes
// (2 pixels a byte; app/spectra6/src/palette.ts).
const panelPixels = (bytes: Uint8Array, value: number) =>
  bytes.reduce(
    (count, byte) => count + Number(byte >> 4 === value) + Number((byte & 0x0f) === value),
    0
  );

const PANEL_RED = 0x3;
const PANEL_GREEN = 0x6;

// The text's width in a font, at size and weight.
const widthIn = (font: string, text: string) => {
  const context = createCanvas(10, 10).getContext('2d');
  context.font = font;

  return context.measureText(text).width;
};

beforeAll(() => {
  registerFonts(webFontsDirectory());
});

describe('the keg states, drawn in Node', () => {
  it.each(cases)('draws $state on $name, at the size the tap takes', (picture) => {
    const drawn = drawKegPicture(picture.state, lines[picture.state], date, picture.wholeScreen);

    expect(drawn.width).toBe(400);
    expect(drawn.height).toBe(picture.height);
    expect(drawn.pixels.length).toBe(400 * picture.height * 4);
    expect(drawn.bytes.length).toBe(picture.bytes);
  });

  // Dithering leaves a few pixels of other colours where it mixes them at the
  // edges, so the other stamp's colour only has to be rare.
  it('stamps Keg empty in red and Keg ready in green, on the panel too', () => {
    const empty = drawKegPicture('empty', lines.empty, date, false).bytes;
    const ready = drawKegPicture('ready', lines.ready, date, false).bytes;

    expect(panelPixels(empty, PANEL_RED)).toBeGreaterThan(2000);
    expect(panelPixels(empty, PANEL_GREEN)).toBeLessThan(panelPixels(empty, PANEL_RED) / 100);
    expect(panelPixels(ready, PANEL_GREEN)).toBeGreaterThan(2000);
    expect(panelPixels(ready, PANEL_RED)).toBeLessThan(panelPixels(ready, PANEL_GREEN) / 100);
  });

  it('needs no browser', () => {
    const page = globalThis as Record<string, unknown>;

    expect(page.document).toBeUndefined();
    expect(page.window).toBeUndefined();

    drawKegPicture('empty', lines.empty, date, true);

    expect(page.document).toBeUndefined();
    expect(page.window).toBeUndefined();
  });

  it('draws with the web app’s fonts, by the names its pages give them', () => {
    expect(GlobalFonts.has('Permanent Marker')).toBe(true);
    expect(GlobalFonts.has('Roboto')).toBe(true);
    expect(GlobalFonts.has('Gelasio')).toBe(true);
    expect(GlobalFonts.has('Cousine')).toBe(true);
    // Each name finds its own font: a name that found none would fall back to
    // another. (Where there are no other fonts, as in the container, a missing
    // one falls back to one of these, so they're compared with each other.)
    expect(widthIn('40px "Permanent Marker"', 'Tapped out')).not.toBeCloseTo(
      widthIn('40px Roboto', 'Tapped out')
    );
  });

  it('stamps in bold: the variable Roboto at weight 700 is Roboto Bold', () => {
    GlobalFonts.registerFromPath(staticRobotoBold, 'Static Roboto Bold', { weight: '700' });
    const bold = widthIn('700 62px Roboto', 'KEG EMPTY');

    expect(bold).toBeCloseTo(widthIn('700 62px "Static Roboto Bold"', 'KEG EMPTY'), 1);
    expect(bold).toBeGreaterThan(widthIn('400 62px Roboto', 'KEG EMPTY') + 2);
  });
});

describe("a keg state's line and date", () => {
  const kegLines = { empty: ['Gone too soon', 'Tapped out'], ready: ['Coming soon'] };
  const onTheTap = (state: KegState, line: string) => ({
    kind: 'keg' as const,
    state,
    line,
    date: date.toISOString(),
  });
  // pickLine taking the first line it can
  const first = () => 0;

  it('never takes the line the tap shows for the same state', () => {
    expect(chooseKegLine(kegLines, 'empty', onTheTap('empty', 'Gone too soon'), first)).toBe(
      'Tapped out'
    );
  });

  it("can take any line when the tap shows the other state, or a picture that isn't a keg state", () => {
    expect(chooseKegLine(kegLines, 'empty', onTheTap('ready', 'Gone too soon'), first)).toBe(
      'Gone too soon'
    );
    expect(chooseKegLine(kegLines, 'empty', null, first)).toBe('Gone too soon');
  });

  it('takes the only line there is, even if the tap shows it', () => {
    expect(chooseKegLine(kegLines, 'ready', onTheTap('ready', 'Coming soon'), first)).toBe(
      'Coming soon'
    );
  });

  it('dates it now, or yesterday at midday', () => {
    const now = new Date(2026, 0, 1, 0, 15);

    expect(kegDate('today', now)).toBe(now);
    expect(kegDate('yesterday', now)).toEqual(new Date(2025, 11, 31, 12));
  });
});
