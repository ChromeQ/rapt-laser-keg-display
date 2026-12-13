// The keg states, Keg empty and Keg ready: their line and date, drawn in Node by
// the web app's own drawKegState (app/web/src/keg-states.ts) with its fonts
// (registerFonts), then turned into the panel's six colours for the tap's POST
// /image.
import { encodeSpectra6 } from '@chromeq/davbar-spectra6';
import {
  drawKegState,
  pickLine,
  yesterday,
  type KegLines,
  type KegState,
} from '@chromeq/davbar-web/keg-states';
import type { PictureSource } from '@chromeq/davbar-web/picture-source';
import { IMAGE_SIZE, SCREEN_HEIGHT } from '@chromeq/davbar-web/screen';
import { createCanvas } from '@napi-rs/canvas';

import { pageContext } from './canvas.ts';

// The day a keg was kicked or cleaned, as a request gives it.
export type KegDay = 'today' | 'yesterday';

// Now, or for yesterday, midday the day before, as the web app's Today and
// Yesterday buttons.
export const kegDate = (day: KegDay, now = new Date()) =>
  day === 'yesterday' ? yesterday(now) : now;

// A line from config/keg-lines.json, never the one on the tap now if it shows
// the same state. The tap keeps that line in its picture's source, so the
// service needs nothing of its own to remember it. random is as pickLine's.
export const chooseKegLine = (
  lines: KegLines,
  state: KegState,
  onTheTap: PictureSource | null,
  random = Math.random
) =>
  pickLine(
    lines[state],
    onTheTap?.kind === 'keg' && onTheTap.state === state ? onTheTap.line : null,
    random
  );

export type KegPicture = {
  width: number;
  height: number;
  // As drawn, before the six colours: 4 bytes a pixel (red, green, blue, alpha).
  pixels: Uint8ClampedArray;
  // As the tap takes it: 2 pixels a byte, so 80,000 bytes for the square or
  // 120,000 for the whole screen.
  bytes: Uint8Array;
};

// The 400 x 400 square, or with wholeScreen the whole 400 x 600 screen, for a tap
// with no laser on purpose (docs/display.md, No laser on purpose). The board's
// border is drawn for one or the other, so a picture for one doesn't suit the
// other.
export const drawKegPicture = (
  state: KegState,
  line: string,
  date: Date,
  wholeScreen: boolean
): KegPicture => {
  const width = IMAGE_SIZE;
  const height = wholeScreen ? SCREEN_HEIGHT : IMAGE_SIZE;
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');

  drawKegState(pageContext(context), state, line, date, height);

  const { data } = context.getImageData(0, 0, width, height);
  const pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
  // The encoder copies the pixels, so they're passed as they are.
  const { bytes } = encodeSpectra6(
    new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    width,
    height
  );

  return { width, height, pixels, bytes };
};
