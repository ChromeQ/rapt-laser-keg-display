// Lines of text over a beer's picture, such as its ABV, or "Berlin" above it and
// "Lager" below (docs/plans/2026-12-text-lines.md). They're never part of the
// picture the library keeps, so never part of the beer's ID: the tap keeps them
// beside it (<id>.lines), and they're drawn over the picture each time it's sent.
// The voice service uses this too, to draw a beer's lines and change its ABV.
//
// A line is drawn crisp: its letters and outline are worked out at full strength
// (textLinePixels), then put over the picture after its six colours are chosen
// (stampTextLines), so the dots that make the picture's other colours stop at the
// letters' edges. In one of the screen's six colours, a line is as clean as the
// strip's numbers; in any other, it's mixed from them in dots, inside its crisp
// edges (mixedValues). Its colour and outline can be Auto: black or white,
// whichever stands out from the picture behind it.
import { encodeSpectra6, SPECTRA6_PALETTE } from '@chromeq/davbar-spectra6';

import { textCharacters } from './font-characters';
import { chalkCharacters } from './keg-line-rules';
import { IMAGE_SIZE, SCREEN_HEIGHT } from './screen';
import { HIDDEN_X, HIDDEN_Y } from './strip';

export const LINE_ALIGNS = ['left', 'centre', 'right'] as const;
export type LineAlign = (typeof LINE_ALIGNS)[number];

export const LINE_COLOURS = ['black', 'white', 'red', 'yellow', 'green', 'blue'] as const;
export type LineColour = (typeof LINE_COLOURS)[number];

// A line's colour or outline as chosen: one of the six, or Auto. Auto letters
// are black on a light picture and white on a dark one; an Auto outline is the
// other way round, white on light and black on dark (lineColours).
export const LINE_CHOICES = [...LINE_COLOURS, 'auto'] as const;
export type LineChoice = (typeof LINE_CHOICES)[number];

// Any other colour, as #rrggbb in small letters, mixed from the six in dots.
export type HexColour = `#${string}`;

// A line's colour or outline as chosen: one of the six, Auto, or any other colour.
export type LinePaint = LineChoice | HexColour;

const HEX = /^#[0-9a-f]{6}$/i;

export const isHexColour = (value: unknown): value is HexColour =>
  typeof value === 'string' && HEX.test(value);

// How thick an outline is, for the size of its letters (outlineWidthFor).
export const OUTLINE_THICKNESSES = ['thin', 'normal', 'thick'] as const;
export type OutlineThickness = (typeof OUTLINE_THICKNESSES)[number];

// Only the fonts built into the app page, which the voice service has too.
export const LINE_FONTS = ['Roboto', 'Gelasio', 'Cousine', 'Permanent Marker'] as const;
export type LineFont = (typeof LINE_FONTS)[number];

// Every font has a bold but Permanent Marker.
export const hasBold = (font: LineFont) => font !== 'Permanent Marker';

export type TextLine = {
  text: string;
  align: LineAlign;
  // 0 at the top of what the case's window shows, 1 at the bottom (placeLine).
  y: number;
  // In pixels: the font's size, before any shrinking to fit (fitLine).
  size: number;
  font: LineFont;
  // Every font but Permanent Marker, which has one weight.
  bold: boolean;
  colour: LinePaint;
  outline: LinePaint | null;
  // Kept with no outline too, for when one is picked again. Lines from before
  // there was a choice are normal.
  thickness: OutlineThickness;
};

export const MAX_LINE_CHARACTERS = 40;
export const MIN_LINE_SIZE = 12;
export const MAX_LINE_SIZE = 120;
// The most a beer's lines take as JSON, as the tap keeps them
// (BeerLibrary::MaxLinesBytes).
export const MAX_LINES_BYTES = 4096;
// How far in from the case's window a line keeps.
export const LINE_MARGIN = 8;

// Each colour as the panel shows it and as the tap's bytes give it
// (app/spectra6/src/palette.ts).
const PALETTE_ORDER: LineColour[] = ['black', 'white', 'yellow', 'red', 'blue', 'green'];

export const LINE_PALETTE = Object.fromEntries(
  PALETTE_ORDER.map((colour, index) => {
    const { r, g, b, value } = SPECTRA6_PALETTE[index]!;
    const hex = `#${[r, g, b].map((part) => part.toString(16).padStart(2, '0')).join('')}`;

    return [colour, { hex, value }];
  })
) as Record<LineColour, { hex: HexColour; value: number }>;

// A colour as a line keeps it, or null if it isn't one: one of the six by name,
// so it's drawn clean, even when it comes as its #rrggbb, such as from the
// eyedropper; Auto; or any other colour as #rrggbb in small letters.
export const linePaint = (value: unknown): LinePaint | null => {
  if (LINE_CHOICES.includes(value as LineChoice)) {
    return value as LineChoice;
  }

  if (!isHexColour(value)) {
    return null;
  }

  const hex = value.toLowerCase() as HexColour;

  return LINE_COLOURS.find((colour) => LINE_PALETTE[colour].hex === hex) ?? hex;
};

// A colour as drawn, as #rrggbb.
export const paintHex = (paint: LineColour | HexColour) =>
  isHexColour(paint) ? paint : LINE_PALETTE[paint].hex;

// A line's text as kept: tabs and line breaks made spaces. Spaces at either end
// are kept: they move the letters from the edge the line is aligned to.
export const tidyLineText = (text: string) => text.replace(/\p{Cc}/gu, ' ');

// A line's letters, and the spaces typed before and after them.
const lineParts = (text: string) => {
  const tidied = tidyLineText(text);
  const letters = tidied.trim();
  const start = tidied.length - tidied.trimStart().length;

  return {
    leading: tidied.slice(0, start),
    letters,
    trailing: tidied.slice(start + letters.length),
  };
};

const fontCharacters: Record<LineFont, string> = {
  Roboto: textCharacters,
  Gelasio: textCharacters,
  Cousine: textCharacters,
  'Permanent Marker': chalkCharacters,
};

// The first character of text the font doesn't have, or null.
export const missingLineCharacter = (text: string, font: LineFont) =>
  [...text].find((character) => !fontCharacters[font].includes(character)) ?? null;

// What's wrong with a line's text, said for the web app, or null if nothing is.
export const lineTextProblem = (text: string, font: LineFont): string | null => {
  const tidied = tidyLineText(text);

  if (!tidied.trim()) {
    return 'Write something, or delete the line.';
  }

  if ([...tidied].length > MAX_LINE_CHARACTERS) {
    return `A line is at most ${MAX_LINE_CHARACTERS} characters.`;
  }

  const missing = missingLineCharacter(tidied, font);

  return missing === null ? null : `${font} has no “${missing}”.`;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  list.includes(value as T);

// A line from the tap, or null if it breaks the rules.
const readTextLine = (value: unknown): TextLine | null => {
  if (!isObject(value)) {
    return null;
  }

  const { text, align, y, size, font, bold } = value;
  const colour = linePaint(value.colour);
  const outline = value.outline === null ? null : linePaint(value.outline);
  const thickness = value.thickness === undefined ? 'normal' : value.thickness;

  if (
    typeof text !== 'string' ||
    !isOneOf(LINE_FONTS, font) ||
    lineTextProblem(text, font) !== null ||
    !isOneOf(LINE_ALIGNS, align) ||
    typeof y !== 'number' ||
    !(y >= 0 && y <= 1) ||
    typeof size !== 'number' ||
    !Number.isInteger(size) ||
    size < MIN_LINE_SIZE ||
    size > MAX_LINE_SIZE ||
    typeof bold !== 'boolean' ||
    colour === null ||
    (outline === null && value.outline !== null) ||
    !isOneOf(OUTLINE_THICKNESSES, thickness)
  ) {
    return null;
  }

  return { text: tidyLineText(text), align, y, size, font, bold, colour, outline, thickness };
};

// A beer's lines as the tap gave them (GET /library/<id>.lines, parsed), leaving
// out any that break the rules, or none if it isn't a list.
export const readTextLines = (value: unknown): TextLine[] =>
  Array.isArray(value)
    ? value.map(readTextLine).filter((line): line is TextLine => line !== null)
    : [];

// The lines that can be drawn: those being typed may not be yet.
export const usableLines = (lines: TextLine[]) =>
  lines.filter((line) => lineTextProblem(line.text, line.font) === null);

// The lines top to bottom, by their place up and down: as the web app lists
// them, as the tap keeps them, and as they're drawn, so a lower line goes over
// a higher one where they meet. Lines at the same place keep their order.
export const linesInOrder = <Line extends Pick<TextLine, 'y'>>(lines: readonly Line[]) =>
  [...lines].sort((a, b) => a.y - b.y);

// The web app's lines, and the one whose settings show, or null.
export type LinesState = { lines: TextLine[]; open: number | null };

// The lines put back in order once one is let go (linesInOrder), the open one
// still open; the same state if they were in order.
export const settleLines = (state: LinesState): LinesState => {
  const lines = linesInOrder(state.lines);

  if (lines.every((line, index) => line === state.lines[index])) {
    return state;
  }

  return {
    lines,
    open: state.open === null ? null : lines.indexOf(state.lines[state.open]!),
  };
};

// The lines as they're kept: the usable ones, top to bottom, each with its text
// tidied and its place to a thousandth.
export const keptLines = (lines: TextLine[]): TextLine[] =>
  linesInOrder(usableLines(lines)).map((line) => ({
    text: tidyLineText(line.text),
    align: line.align,
    y: Math.round(line.y * 1000) / 1000,
    size: line.size,
    font: line.font,
    bold: line.bold,
    colour: line.colour,
    outline: line.outline,
    thickness: line.thickness,
  }));

// As the tap keeps them with a beer (keptLines), or null if they're over
// MAX_LINES_BYTES.
export const linesText = (lines: TextLine[]): string | null => {
  const text = JSON.stringify(keptLines(lines));

  return new TextEncoder().encode(text).length <= MAX_LINES_BYTES ? text : null;
};

export const sameLines = (a: TextLine[], b: TextLine[]) => linesText(a) === linesText(b);

// Where lines may go: what the case's window shows of the picture, LINE_MARGIN
// in from its edges. The picture is the square above the strip, whose bottom
// meets the strip, or, on a tap with no laser on purpose, the whole screen.
export type LineArea = { left: number; top: number; right: number; bottom: number };

export const lineArea = (wholeScreen: boolean): LineArea => ({
  left: HIDDEN_X + LINE_MARGIN,
  top: HIDDEN_Y + LINE_MARGIN,
  right: IMAGE_SIZE - HIDDEN_X - LINE_MARGIN,
  bottom: (wholeScreen ? SCREEN_HEIGHT - HIDDEN_Y : IMAGE_SIZE) - LINE_MARGIN,
});

// An outline's width each side of the letters' edges, for their size: normal is
// about a twelfth of it, thin a twentieth and thick a seventh. At least 2 pixels,
// so it shows on the screen, which makes small letters' thin the same as their
// normal; thick is always wider.
export const outlineWidthFor = (size: number, thickness: OutlineThickness) => {
  const normal = Math.max(2, Math.round(size / 12));

  switch (thickness) {
    case 'thin':
      return Math.max(2, Math.min(normal - 1, Math.round(size / 20)));
    case 'normal':
      return normal;
    case 'thick':
      return Math.max(normal + 1, Math.round(size / 7));
  }
};

// A line's: none without an outline.
export const outlineWidth = (line: Pick<TextLine, 'outline' | 'thickness'>, size: number) =>
  line.outline ? outlineWidthFor(size, line.thickness) : 0;

export const lineFont = (line: Pick<TextLine, 'font' | 'bold'>, size: number) =>
  `${line.bold && hasBold(line.font) ? 700 : 400} ${size}px "${line.font}"`;

// A line's letters at a size, as drawn (their ink, not the room the font gives
// them, as some letters reach past it, such as Permanent Marker's J and T):
// width, how far they reach left of where the text is drawn from (before,
// negative when they start to its right), and how far above and below the
// baseline. ascent is at least a capital's, so a line of small letters doesn't
// jump as it's typed. leading and trailing are the width of the spaces typed
// before and after the letters, which take room as letters would. maxWidth is
// set when even the smallest size is too wide: fillText's last argument, which
// draws the letters narrower.
export type LineMetrics = {
  size: number;
  width: number;
  before: number;
  ascent: number;
  descent: number;
  leading: number;
  trailing: number;
  maxWidth?: number;
};

// The room a line takes across, without its outline: its letters and spaces.
const lineWidth = (metrics: LineMetrics) => metrics.leading + metrics.width + metrics.trailing;

// With the text's advance, its width as the font lays it out, which maxWidth
// squeezes.
const measureAt = (
  context: CanvasRenderingContext2D,
  line: TextLine,
  size: number
): LineMetrics & { advance: number } => {
  context.font = lineFont(line, size);
  context.textAlign = 'left';

  const { leading, letters, trailing } = lineParts(line.text);
  const text = context.measureText(letters);
  const capital = context.measureText('H');
  const spaces = (each: string) => (each ? context.measureText(each).width : 0);

  return {
    size,
    width: text.actualBoundingBoxLeft + text.actualBoundingBoxRight,
    before: text.actualBoundingBoxLeft,
    ascent: Math.max(text.actualBoundingBoxAscent, capital.actualBoundingBoxAscent),
    descent: Math.max(0, text.actualBoundingBoxDescent),
    leading: spaces(leading),
    trailing: spaces(trailing),
    advance: text.width,
  };
};

// The line's letters at its size, or smaller, a pixel at a time, if it's too wide
// for the area with its outline; at the smallest size, squeezed narrower.
export const fitLine = (
  context: CanvasRenderingContext2D,
  line: TextLine,
  area: LineArea
): LineMetrics => {
  const room = (size: number) => area.right - area.left - outlineWidth(line, size) * 2;
  let measured = measureAt(context, line, line.size);

  while (measured.size > MIN_LINE_SIZE && lineWidth(measured) > room(measured.size)) {
    measured = measureAt(context, line, measured.size - 1);
  }

  const { advance, ...metrics } = measured;

  if (lineWidth(metrics) <= room(metrics.size)) {
    return metrics;
  }

  // Squeezed, the letters are drawn narrower about where they're drawn from,
  // and the spaces are narrower with them.
  const scale = room(metrics.size) / lineWidth(metrics);
  const leading = metrics.leading * scale;
  const trailing = metrics.trailing * scale;

  return {
    ...metrics,
    width: room(metrics.size) - leading - trailing,
    before: metrics.before * scale,
    leading,
    trailing,
    maxWidth: advance * scale,
  };
};

// Where a line goes. x is where its letters are drawn from, left aligned, and
// baseline their baseline. box is the letters as drawn with their outline, and
// any spaces typed before or after them: across, its left edge, middle or right
// edge is at the area's, by the line's align; down, at y 0 its top is at the
// area's top, at 1 its bottom is at the area's bottom, and between, in
// proportion. letters is the same without the spaces, for Auto colours.
type Box = { left: number; top: number; right: number; bottom: number };

export type LinePlace = {
  x: number;
  baseline: number;
  box: Box;
  letters: Box;
};

export const placeLine = (
  line: Pick<TextLine, 'align' | 'y' | 'outline' | 'thickness'>,
  metrics: LineMetrics,
  area: LineArea
): LinePlace => {
  const outline = outlineWidth(line, metrics.size);
  const above = metrics.ascent + outline;
  const height = above + metrics.descent + outline;
  const width = lineWidth(metrics) + outline * 2;
  const top = area.top + line.y * (area.bottom - area.top - height);
  const left =
    line.align === 'left'
      ? area.left
      : line.align === 'right'
        ? area.right - width
        : (area.left + area.right - width) / 2;

  const box = { left, top, right: left + width, bottom: top + height };

  return {
    x: left + metrics.leading + outline + metrics.before,
    baseline: top + above,
    box,
    letters: { ...box, left: left + metrics.leading, right: box.right - metrics.trailing },
  };
};

// Each usable line's size and place, for drawing it, and for the web app, for
// finding the line under the pointer.
export const layoutLines = (
  context: CanvasRenderingContext2D,
  lines: TextLine[],
  wholeScreen: boolean
) => {
  const area = lineArea(wholeScreen);

  return lines.map((line) => {
    if (lineTextProblem(line.text, line.font) !== null) {
      return null;
    }

    const metrics = fitLine(context, line, area);

    return { line, metrics, place: placeLine(line, metrics, area) };
  });
};

type Laid = NonNullable<ReturnType<typeof layoutLines>[number]>;

// The laid lines as they're drawn: top to bottom (linesInOrder).
const drawingOrder = (laid: ReturnType<typeof layoutLines>) =>
  linesInOrder(laid.filter((each) => each !== null).map((each) => ({ ...each, y: each.line.y })));

// The picture behind the lines as composed, before its six colours: 4 bytes a
// pixel, IMAGE_SIZE wide, as tall as the square or, for wholeScreen, the whole
// screen. It decides each Auto colour.
export type LinePicture = Uint8ClampedArray | Uint8Array;

// Each 0-255 sRGB value as linear light.
const LINEAR = Array.from({ length: 256 }, (_, value) => {
  const part = value / 255;

  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
});

// The relative luminance (WCAG) at which black and white contrast equally with
// a colour: below it, white stands out more. About 0.18, a middle grey.
const EVEN_CONTRAST = Math.sqrt(1.05 * 0.05) - 0.05;

// Whether the picture is light behind a box: the mean relative luminance of its
// pixels. A box off the picture is light, as the screen's white is.
const isLightBehind = (picture: LinePicture, height: number, box: Box) => {
  const left = Math.max(0, Math.floor(box.left));
  const top = Math.max(0, Math.floor(box.top));
  const right = Math.min(IMAGE_SIZE, Math.ceil(box.right));
  const bottom = Math.min(height, Math.ceil(box.bottom));
  let total = 0;
  let count = 0;

  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const at = (y * IMAGE_SIZE + x) * 4;

      total +=
        0.2126 * LINEAR[picture[at]!]! +
        0.7152 * LINEAR[picture[at + 1]!]! +
        0.0722 * LINEAR[picture[at + 2]!]!;
      count++;
    }
  }

  return count === 0 || total / count >= EVEN_CONTRAST;
};

// A line's letters and outline as drawn, Auto made black or white by the
// picture behind the line, or as if it were light with none.
export const lineColours = (
  line: Pick<TextLine, 'colour' | 'outline'>,
  box: Box,
  picture: LinePicture | null,
  wholeScreen: boolean
): { colour: LineColour | HexColour; outline: LineColour | HexColour | null } => {
  const height = wholeScreen ? SCREEN_HEIGHT : IMAGE_SIZE;

  if (picture && picture.length !== IMAGE_SIZE * height * 4) {
    throw new Error("The picture behind the lines isn't their layout's size.");
  }

  const light =
    !picture ||
    (line.colour !== 'auto' && line.outline !== 'auto') ||
    isLightBehind(picture, height, box);
  const choose = (choice: LinePaint, onLight: LineColour, onDark: LineColour) =>
    choice !== 'auto' ? choice : light ? onLight : onDark;

  return {
    colour: choose(line.colour, 'black', 'white'),
    outline: line.outline && choose(line.outline, 'white', 'black'),
  };
};

const prepare = (context: CanvasRenderingContext2D, laid: Laid) => {
  context.font = lineFont(laid.line, laid.metrics.size);
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  context.lineJoin = 'round';
  context.lineWidth = outlineWidth(laid.line, laid.metrics.size) * 2;
};

// The spaces at its ends take room (fitLine) but aren't drawn.
const text = (laid: Laid) => lineParts(laid.line.text).letters;

// fillText and strokeText's last argument, which squeezes a line too wide for
// the window
const squeeze = (laid: Laid) =>
  laid.metrics.maxWidth === undefined ? [] : [laid.metrics.maxWidth];

// The lines as they look, smooth, over a picture: for Compose, where they show
// while being placed. The screen's own come from textLinePixels. picture is the
// one behind them (LinePicture), for any Auto colour.
export const drawTextLines = (
  context: CanvasRenderingContext2D,
  lines: TextLine[],
  wholeScreen: boolean,
  picture: LinePicture | null = null
) => {
  context.save();

  for (const laid of drawingOrder(layoutLines(context, lines, wholeScreen))) {
    const { colour, outline } = lineColours(laid.line, laid.place.letters, picture, wholeScreen);

    prepare(context, laid);

    if (outline) {
      context.strokeStyle = paintHex(outline);
      context.strokeText(text(laid), laid.place.x, laid.place.baseline, ...squeeze(laid));
    }

    context.fillStyle = paintHex(colour);
    context.fillText(text(laid), laid.place.x, laid.place.baseline, ...squeeze(laid));
  }

  context.restore();
};

// No line on this pixel.
export const NO_LINE = 0xff;

// The last few colours other than the six, mixed (mixedValues): the lines are
// drawn again with each change while they're edited.
const MIXED_KEPT = 8;
const mixed = new Map<string, Uint8Array>();

// Each pixel's value in the tap's bytes for a colour other than the six, on a
// picture this tall, IMAGE_SIZE wide: the dots the screen would mix it from if
// the whole picture were that colour (encodeSpectra6). A line in it takes the
// dots under its letters, so they're as even as a background in it, and its
// edges stay crisp.
export const mixedValues = (hex: HexColour, height: number) => {
  const key = `${hex} ${height}`;
  const kept = mixed.get(key);

  if (kept) {
    return kept;
  }

  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const pixels = new Uint8Array(IMAGE_SIZE * height * 4);

  for (let at = 0; at < pixels.length; at += 4) {
    pixels[at] = red!;
    pixels[at + 1] = green!;
    pixels[at + 2] = blue!;
    pixels[at + 3] = 255;
  }

  const { bytes } = encodeSpectra6(pixels, IMAGE_SIZE, height);
  const values = new Uint8Array(IMAGE_SIZE * height);

  for (let index = 0; index < values.length; index++) {
    const byte = bytes[index >> 1]!;

    values[index] = index % 2 === 0 ? byte >> 4 : byte & 0x0f;
  }

  if (mixed.size >= MIXED_KEPT) {
    mixed.delete(mixed.keys().next().value!);
  }

  mixed.set(key, values);

  return values;
};

// Which colour each pixel of the picture takes from the lines, by its value in
// the tap's bytes, or NO_LINE: a pixel is a line's where its letters or outline
// cover at least half of it, and takes its colour, or for a colour other than the
// six, that pixel's dot of it (mixedValues). A lower line goes over a higher one,
// and a line's letters over its outline. context is a blank canvas the picture's size (400 x
// 400, or 400 x 600 for wholeScreen), drawn on to work it out, and picture the
// one behind the lines (LinePicture), for any Auto colour.
export const textLinePixels = (
  context: CanvasRenderingContext2D,
  lines: TextLine[],
  wholeScreen: boolean,
  picture: LinePicture | null = null
): Uint8Array => {
  const width = IMAGE_SIZE;
  const height = wholeScreen ? SCREEN_HEIGHT : IMAGE_SIZE;
  const pixels = new Uint8Array(width * height).fill(NO_LINE);

  const valueAt = (paint: LineColour | HexColour): ((index: number) => number) => {
    if (isHexColour(paint)) {
      const values = mixedValues(paint, height);

      return (index) => values[index]!;
    }

    const { value } = LINE_PALETTE[paint];

    return () => value;
  };

  const mark = (laid: Laid, paint: LineColour | HexColour, draw: () => void) => {
    const value = valueAt(paint);
    // Its box, with a pixel to spare for smoothing, on the canvas
    const left = Math.max(0, Math.floor(laid.place.box.left) - 1);
    const top = Math.max(0, Math.floor(laid.place.box.top) - 1);
    const right = Math.min(width, Math.ceil(laid.place.box.right) + 1);
    const bottom = Math.min(height, Math.ceil(laid.place.box.bottom) + 1);

    if (right <= left || bottom <= top) {
      return;
    }

    context.clearRect(left, top, right - left, bottom - top);
    draw();

    const { data } = context.getImageData(left, top, right - left, bottom - top);

    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        if (data[((y - top) * (right - left) + (x - left)) * 4 + 3]! >= 128) {
          pixels[y * width + x] = value(y * width + x);
        }
      }
    }
  };

  context.save();

  for (const laid of drawingOrder(layoutLines(context, lines, wholeScreen))) {
    prepare(context, laid);
    context.fillStyle = '#000000';
    context.strokeStyle = '#000000';

    const { colour, outline } = lineColours(laid.line, laid.place.letters, picture, wholeScreen);

    if (outline) {
      mark(laid, outline, () =>
        context.strokeText(text(laid), laid.place.x, laid.place.baseline, ...squeeze(laid))
      );
    }

    mark(laid, colour, () =>
      context.fillText(text(laid), laid.place.x, laid.place.baseline, ...squeeze(laid))
    );
  }

  context.restore();

  return pixels;
};

// The picture's bytes for the tap (2 pixels a byte, the left one in the high
// half) with the lines' pixels (textLinePixels) put over them. The bytes are
// changed and returned.
export const stampTextLines = (bytes: Uint8Array, pixels: Uint8Array) => {
  if (pixels.length !== bytes.length * 2) {
    throw new Error("The lines' pixels aren't the picture's size.");
  }

  for (let index = 0; index < pixels.length; index++) {
    const value = pixels[index]!;

    if (value !== NO_LINE) {
      const byte = index >> 1;

      bytes[byte] =
        index % 2 === 0 ? (bytes[byte]! & 0x0f) | (value << 4) : (bytes[byte]! & 0xf0) | value;
    }
  }

  return bytes;
};

// The ABV line: the first with a number and % in it, such as "5.2% ABV", "ABV 5%"
// or "Alc 4.8 %".
const ABV = /(\d+(?:[.,]\d+)?)\s*%/;

export const MAX_ABV = 20;

// One decimal always, as decals show it: 5 is "5.0%".
export const formatAbv = (abv: number) => `${(Math.round(abv * 10) / 10).toFixed(1)}%`;

// "Add ABV" in the web app, and voice when a beer has no ABV line: bottom centre,
// bold, Auto with an Auto outline: black outlined white on a light picture, white
// outlined black on a dark one.
export const abvLine = (abv: number): TextLine => ({
  text: `${formatAbv(abv)} ABV`,
  align: 'centre',
  y: 1,
  size: 36,
  font: 'Roboto',
  bold: true,
  colour: 'auto',
  outline: 'auto',
  thickness: 'normal',
});

export const abvLineIndex = (lines: TextLine[]) =>
  lines.findIndex((line) => lineTextProblem(line.text, line.font) === null && ABV.test(line.text));

// The ABV the lines show, as "5.2%", or null if none does.
export const abvOf = (lines: TextLine[]) => {
  const index = abvLineIndex(lines);
  const match = index < 0 ? null : ABV.exec(lines[index]!.text);

  return match ? `${match[1]!.replace(',', '.')}%` : null;
};

// Lines this near the bottom are in the ABV line's place.
const NEAR_BOTTOM = 0.875;
// Space left between the ABV line and a line below it.
const ABV_GAP = 6;

// About how tall a line is drawn, letters and outline, without a canvas to
// measure it: a capital's height and a little below, as most lines have.
const roughHeight = (line: TextLine) => line.size * 0.95 + outlineWidth(line, line.size) * 2;

// Where a new ABV line goes: at the bottom, or when a line is there already,
// such as the beer's name, just above the highest of those, so they don't sit on
// each other. wholeScreen is the layout it's placed for; it keeps its place in
// proportion on the other.
export const abvLineY = (lines: TextLine[], wholeScreen: boolean) => {
  const below = usableLines(lines).filter((line) => line.y >= NEAR_BOTTOM);

  if (below.length === 0) {
    return 1;
  }

  const area = lineArea(wholeScreen);
  const room = area.bottom - area.top;
  const top = Math.min(...below.map((line) => area.top + line.y * (room - roughHeight(line))));
  const abvHeight = roughHeight(abvLine(0));

  return snapLineY((top - ABV_GAP - abvHeight - area.top) / (room - abvHeight));
};

// The lines with the ABV set: the ABV line's number and % replaced, keeping the
// rest of the line and its look, or the ABV line added (abvLine, at abvLineY).
export const withAbv = (lines: TextLine[], abv: number, wholeScreen = false): TextLine[] => {
  const index = abvLineIndex(lines);

  if (index < 0) {
    return [...lines, { ...abvLine(abv), y: abvLineY(lines, wholeScreen) }];
  }

  return lines.map((line, each) => {
    if (each !== index) {
      return line;
    }

    const text = line.text.replace(ABV, formatAbv(abv));

    // A line already at its most characters may not take the longer number.
    return { ...line, text: lineTextProblem(text, line.font) ? abvLine(abv).text : text };
  });
};

// "Add a line" in the web app: bold Roboto, Auto with an Auto outline, in the
// first free place of the top, the bottom, the middle and the quarters, so
// "Berlin" then "Lager" go above and below the beer, and a new line doesn't sit
// on an old one. With no image, onlyText, the words are the picture, so the
// middle comes first, then the quarters above and below it.
const FREE_PLACES = [0, 1, 0.5, 0.25, 0.75];
const FREE_PLACES_ONLY_TEXT = [0.5, 0.25, 0.75, 0, 1];

export const newTextLine = (lines: TextLine[], onlyText = false): TextLine => ({
  text: '',
  align: 'centre',
  y:
    (onlyText ? FREE_PLACES_ONLY_TEXT : FREE_PLACES).find((y) =>
      lines.every((line) => Math.abs(line.y - y) >= 0.125)
    ) ?? 0.5,
  size: 48,
  font: 'Roboto',
  bold: true,
  colour: 'auto',
  outline: 'auto',
  thickness: 'normal',
});

// Within this of the top, middle or bottom, the Up–down slider snaps to it, as
// landing on one exactly by dragging is hard.
const Y_SNAP = 0.02;

export const snapLineY = (y: number) => {
  const clamped = Math.min(1, Math.max(0, y));
  const mark = [0, 0.5, 1].find((each) => Math.abs(each - clamped) < Y_SNAP);

  return mark ?? Math.round(clamped * 1000) / 1000;
};

// The Up–down slider's step: an arrow key moves a line this far, about 2 pixels.
export const LINE_Y_STEP = 0.005;

// The y the Up–down slider gives. Only a drag snaps (snapLineY): an arrow key's
// step is smaller than the snap, so it would never leave the top, middle or
// bottom.
export const sliderLineY = (value: number, dragging: boolean) =>
  dragging ? snapLineY(value) : Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;

// A line dragged down by dy pixels (up when negative): its y, as far as the area
// lets it go. Its box is where it was when the drag started.
export const draggedLineY = (
  startY: number,
  box: LinePlace['box'],
  dy: number,
  wholeScreen: boolean
) => {
  const area = lineArea(wholeScreen);
  const room = area.bottom - area.top - (box.bottom - box.top);

  return room > 0 ? snapLineY(startY + dy / room) : startY;
};

// The index of the laid line whose box holds the point, the one drawn on top if
// more do (drawingOrder: the lowest, or the last of those at its place), with a
// few pixels to spare for a finger, or -1.
export const lineAtPoint = (
  laid: ReturnType<typeof layoutLines>,
  x: number,
  y: number,
  spare = 4
) => {
  let found = -1;

  laid.forEach((each, index) => {
    const box = each?.place.box;

    if (
      box &&
      x >= box.left - spare &&
      x <= box.right + spare &&
      y >= box.top - spare &&
      y <= box.bottom + spare &&
      (found < 0 || each.line.y >= laid[found]!.line.y)
    ) {
      found = index;
    }
  });

  return found;
};
