// A beer's picture: KegLand's image, or the library's, decoded by sharp,
// composed as the web app composes one (app.tsx: drawImageInSquare at FIT_ZOOM,
// centred), encoded in the panel's six colours with the beer's lines of text over
// it for POST /image, and as the library's JPEG and thumbnail, without the lines,
// for POST /library.
import { encodeSpectra6 } from '@chromeq/davbar-spectra6';
import {
  JPEG_QUALITIES,
  MAX_PICTURE_BYTES,
  MAX_THUMBNAIL_BYTES,
  THUMBNAIL_SIZE,
} from '@chromeq/davbar-web/library';
import {
  BAND_HEIGHT,
  CENTRED,
  defaultImageBackground,
  drawImageInSquare,
  FIT_ZOOM,
  IMAGE_SIZE,
  SCREEN_HEIGHT,
} from '@chromeq/davbar-web/screen';
import { stampTextLines, textLinePixels, type TextLine } from '@chromeq/davbar-web/text-lines';
import { createCanvas, ImageData, type Canvas } from '@napi-rs/canvas';
import sharp from 'sharp';

import { pageContext } from './canvas.ts';

// sharp refuses an image with more pixels than this before decoding it. The CDN
// sends 800 x 800; KegLand's originals are 2048 x 2048.
export const MAX_IMAGE_PIXELS = 4096 * 4096;

// An image the canvas can draw, with its size, as drawImageInSquare takes it.
const drawable = (canvas: Canvas) => canvas as unknown as CanvasImageSource & Canvas;

// The image's pixels on a canvas. sharp turns it the way its EXIF orientation
// says, as a browser does, and gives 4 bytes a pixel, not premultiplied, as
// ImageData takes them. It throws for anything it can't read.
export const decodeImage = async (bytes: Uint8Array): Promise<Canvas> => {
  const { data, info } = await sharp(bytes, { limitInputPixels: MAX_IMAGE_PIXELS })
    .rotate()
    .toColourspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const canvas = createCanvas(info.width, info.height);
  const pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);

  canvas.getContext('2d').putImageData(new ImageData(pixels, info.width, info.height), 0, 0);

  return canvas;
};

export type ComposedBeer = {
  // The square as composed, before the six colours, 4 bytes a pixel: what the
  // library keeps, even on a whole-screen tap. Never with the lines.
  square: Uint8ClampedArray;
  // The whole screen as composed, for a tap with no laser on purpose, or null.
  whole: Uint8ClampedArray | null;
};

export type BeerPicture = ComposedBeer & {
  // As the tap takes it, with the lines: the square's 80,000 bytes, or the whole
  // screen's 120,000.
  bytes: Uint8Array;
};

const pixelsOf = (canvas: Canvas, height: number) => {
  const { data } = canvas.getContext('2d').getImageData(0, 0, IMAGE_SIZE, height);

  return new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
};

// The picture in the panel's six colours, with the lines put over it crisp
// (text-lines.ts), any Auto colour by the picture behind the line.
const encode = (pixels: Uint8ClampedArray, height: number, lines: TextLine[]) => {
  const { bytes } = encodeSpectra6(
    new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength),
    IMAGE_SIZE,
    height
  );

  if (lines.length === 0) {
    return bytes;
  }

  const canvas = createCanvas(IMAGE_SIZE, height);
  const linePixels = textLinePixels(
    pageContext(canvas.getContext('2d')),
    lines,
    height > IMAGE_SIZE,
    pixels
  );

  return stampTextLines(bytes, linePixels);
};

// The image in the square, whole and centred, on the web app's default image
// background (defaultImageBackground): white in the square, and for wholeScreen,
// a tap with no laser on purpose, the picture blurred, filling the bands above
// and below the square. The library keeps that middle square, just what the
// screen shows. KegLand's pictures are square and fill the square, so the
// library gets the same JPEG, and ID, whichever kind of tap shows it.
export const composeImage = (image: Canvas, wholeScreen: boolean): ComposedBeer => {
  const squareCanvas = createCanvas(IMAGE_SIZE, IMAGE_SIZE);
  const squareContext = squareCanvas.getContext('2d');

  if (!wholeScreen) {
    drawImageInSquare(
      pageContext(squareContext),
      drawable(image),
      FIT_ZOOM,
      CENTRED,
      defaultImageBackground(false)
    );

    return { square: pixelsOf(squareCanvas, IMAGE_SIZE), whole: null };
  }

  const wholeCanvas = createCanvas(IMAGE_SIZE, SCREEN_HEIGHT);

  drawImageInSquare(
    pageContext(wholeCanvas.getContext('2d')),
    drawable(image),
    FIT_ZOOM,
    CENTRED,
    defaultImageBackground(true),
    SCREEN_HEIGHT
  );
  squareContext.drawImage(
    wholeCanvas,
    0,
    BAND_HEIGHT,
    IMAGE_SIZE,
    IMAGE_SIZE,
    0,
    0,
    IMAGE_SIZE,
    IMAGE_SIZE
  );
  return {
    square: pixelsOf(squareCanvas, IMAGE_SIZE),
    whole: pixelsOf(wholeCanvas, SCREEN_HEIGHT),
  };
};

// The composed picture as the tap takes it, with the beer's lines over it: the
// whole screen if it was composed for one, otherwise the square.
export const beerBytes = (composed: ComposedBeer, lines: TextLine[] = []) =>
  composed.whole
    ? encode(composed.whole, SCREEN_HEIGHT, lines)
    : encode(composed.square, IMAGE_SIZE, lines);

// composeImage and beerBytes at once. The beer's lines go over the picture the
// tap takes, never the square.
export const composeBeer = (
  image: Canvas,
  wholeScreen: boolean,
  lines: TextLine[] = []
): BeerPicture => {
  const composed = composeImage(image, wholeScreen);

  return { ...composed, bytes: beerBytes(composed, lines) };
};

// The settings for every JPEG, fixed so the same picture always makes the same
// bytes, and so the same ID on the tap (its CRC-32): asking for the same beer
// again then finds it already saved. A sharp upgrade can still change the bytes;
// beer-picture.test.ts records a CRC-32 to catch that.
const jpegSettings = (quality: number) =>
  ({
    quality,
    progressive: false,
    chromaSubsampling: '4:2:0',
    optimiseCoding: true,
    mozjpeg: false,
  }) as const;

// A JPEG of at most maxBytes, trying the web app's qualities, best first, until
// one fits (jpegOf in app/web/src/library.ts). A 400 x 400 picture always fits
// in 70 KiB at 0.4, even of noise (about 51 KiB), so this is only a guard.
export const jpegOf = async (image: ReturnType<typeof sharp>, maxBytes: number) => {
  for (const quality of JPEG_QUALITIES) {
    const jpeg = await image
      .clone()
      .jpeg(jpegSettings(Math.round(quality * 100)))
      .toBuffer();

    if (jpeg.length <= maxBytes) {
      return jpeg;
    }
  }

  throw new Error('the picture is too detailed to save');
};

// The library's picture (400 x 400, at most 70 KiB) and thumbnail (200 x 200,
// at most 16 KiB), from the composed square. No metadata goes in either.
export const libraryPictures = async (square: Uint8ClampedArray) => {
  const image = sharp(Buffer.from(square.buffer, square.byteOffset, square.byteLength), {
    raw: { width: IMAGE_SIZE, height: IMAGE_SIZE, channels: 4 },
  }).removeAlpha();

  return {
    picture: await jpegOf(image, MAX_PICTURE_BYTES),
    thumbnail: await jpegOf(
      image.clone().resize(THUMBNAIL_SIZE, THUMBNAIL_SIZE, { kernel: 'lanczos3' }),
      MAX_THUMBNAIL_BYTES
    ),
  };
};
