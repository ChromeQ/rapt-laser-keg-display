// How the page drew a picture, kept on the tap with it (source with POST
// /image, image.source in GET /status), so it can be drawn again: a keg state,
// or lines of text with no image. A picture drawn for one layout doesn't suit
// the other: a keg state's border goes round the square or the whole screen,
// and lines are placed in what the case's window shows of either. So with
// nothing in Compose, a new layout draws the tap's picture again for it, with
// the same line and date, or background and lines (docs/display.md, How the
// page drew it). A beer from the library has its ID instead, so the picture says
// which beer it is (beerOnScreen).
import { isObject } from './device-json';
import { KEG_STATES, type KegState } from './keg-states';
import type { Background, BackgroundStyle } from './screen';
import { readTextLines, type TextLine } from './text-lines';

export type PictureSource =
  | { kind: 'keg'; state: KegState; line: string; date: string }
  | { kind: 'beer'; id: string }
  // Lines with no image: the background, which can't be the image blurred, and
  // the lines as kept (keptLines).
  | { kind: 'text'; background: Background; lines: TextLine[] };

// The most the tap keeps (MaxImageSourceLength in esp32/src/ImageManager.h):
// about 12 lines with no image.
export const MAX_SOURCE_BYTES = 2048;

// As the tap keeps it, or null if it's too long to keep, when the picture goes
// without it and is worked from its pixels.
export const sourceText = (source: PictureSource) => {
  const text = JSON.stringify(source);

  return new TextEncoder().encode(text).length <= MAX_SOURCE_BYTES ? text : null;
};

const COLOUR = /^#[0-9a-f]{6}$/i;
// A beer's ID, as the tap gives it (beerIdOf).
const BEER_ID = /^[0-9a-f]{8}$/;
const STYLES: BackgroundStyle[] = ['solid', 'linear', 'radial', 'blur'];

const isColour = (value: unknown): value is string =>
  typeof value === 'string' && COLOUR.test(value);

const readBackground = (value: unknown): Background | null =>
  isObject(value) &&
  STYLES.includes(value.style as BackgroundStyle) &&
  isColour(value.colour) &&
  isColour(value.endColour)
    ? { style: value.style as BackgroundStyle, colour: value.colour, endColour: value.endColour }
    : null;

// The tap's image.source, or null when there's none or it can't be read, when
// the picture is worked from its pixels instead.
export const readPictureSource = (value: unknown): PictureSource | null => {
  if (typeof value !== 'string') {
    return null;
  }

  let source: unknown;

  try {
    source = JSON.parse(value);
  } catch {
    return null;
  }

  if (!isObject(source)) {
    return null;
  }

  if (source.kind === 'keg') {
    const { state, line, date } = source;

    return KEG_STATES.includes(state as KegState) &&
      typeof line === 'string' &&
      typeof date === 'string' &&
      !Number.isNaN(Date.parse(date))
      ? { kind: 'keg', state: state as KegState, line, date }
      : null;
  }

  if (source.kind === 'beer') {
    return typeof source.id === 'string' && BEER_ID.test(source.id)
      ? { kind: 'beer', id: source.id }
      : null;
  }

  // Text from before, written in one box (text, font, size and so on), isn't
  // read: its picture is worked from its pixels.
  if (source.kind === 'text') {
    const background = readBackground(source.background);
    const lines = Array.isArray(source.lines) ? readTextLines(source.lines) : [];

    return background && background.style !== 'blur' && lines.length > 0
      ? { kind: 'text', background, lines }
      : null;
  }

  return null;
};
