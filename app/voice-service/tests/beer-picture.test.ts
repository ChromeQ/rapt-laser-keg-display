import fs from 'node:fs';
import zlib from 'node:zlib';

import { createCanvas } from '@napi-rs/canvas';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import {
  composeBeer,
  decodeImage,
  jpegOf,
  libraryPictures,
  MAX_IMAGE_PIXELS,
} from '../src/beer-picture.ts';

// A made-up beer, 800 x 800 as the CDN sends KegLand's pictures.
const beerPng = fs.readFileSync(new URL('fixtures/beer.png', import.meta.url));

// A pixel's colour, as #rrggbb, in 4-bytes-a-pixel pixels 400 wide.
const colourAt = (pixels: Uint8ClampedArray, x: number, y: number) => {
  const at = (y * 400 + x) * 4;

  return `#${[pixels[at], pixels[at + 1], pixels[at + 2]].map((value) => (value ?? 0).toString(16).padStart(2, '0')).join('')}`;
};

const crc32 = (bytes: Uint8Array) => zlib.crc32(bytes).toString(16).padStart(8, '0');

describe("the beer's picture", () => {
  it('decodes WebP, JPEG and PNG to the same size', async () => {
    const kinds = [
      await sharp(beerPng).webp().toBuffer(),
      await sharp(beerPng).jpeg().toBuffer(),
      beerPng,
    ];

    for (const bytes of kinds) {
      const image = await decodeImage(bytes);

      expect([image.width, image.height]).toEqual([800, 800]);
    }
  });

  it('turns a picture as its EXIF orientation says, as a browser does', async () => {
    const wide = await sharp({
      create: { width: 40, height: 20, channels: 3, background: '#ff0000' },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const image = await decodeImage(wide);

    expect([image.width, image.height]).toEqual([20, 40]);
  });

  it("refuses one with too many pixels, or that isn't a picture", async () => {
    const huge = await sharp({
      create: { width: 4097, height: 4097, channels: 3, background: '#ffffff' },
    })
      .png()
      .toBuffer();

    expect(4097 * 4097).toBeGreaterThan(MAX_IMAGE_PIXELS);
    await expect(decodeImage(huge)).rejects.toThrow(/pixel limit/);
    await expect(decodeImage(Buffer.from('<!DOCTYPE html>'))).rejects.toThrow();
  });
});

describe('composing it', () => {
  it('fits it in the square, centred on white, as the web app does', async () => {
    const picture = composeBeer(await decodeImage(beerPng), false);

    expect(picture.square.length).toBe(400 * 400 * 4);
    expect(picture.whole).toBeNull();
    expect(picture.bytes.length).toBe(80_000);
    // The can's yellow circle, in the middle, a little below the frame's top
    expect(colourAt(picture.square, 200, 167)).toBe('#ffde00');
  });

  it('puts the square in the middle of the whole screen, on the picture blurred', async () => {
    const image = await decodeImage(beerPng);
    const square = composeBeer(image, false);
    const whole = composeBeer(image, true);

    expect(whole.bytes.length).toBe(120_000);
    expect(whole.whole?.length).toBe(400 * 600 * 4);
    // The library keeps the middle square, just what the screen shows: for a
    // square picture, the same as on a square tap, so the same JPEG and ID.
    expect(whole.square).toEqual(whole.whole?.subarray(100 * 400 * 4, 500 * 400 * 4));
    expect(whole.square).toEqual(square.square);
    // The bands are the picture blurred: above and below the middle, the can's
    // pink, not white.
    const pinkness = (y: number) => {
      const at = (y * 400 + 200) * 4;

      return (whole.whole?.[at] ?? 0) - (whole.whole?.[at + 1] ?? 0);
    };

    expect(pinkness(50)).toBeGreaterThan(40);
    expect(pinkness(550)).toBeGreaterThan(40);
  });

  it('draws a picture that isn’t square whole, with white where it doesn’t reach', async () => {
    const wide = createCanvas(800, 400);
    const context = wide.getContext('2d');

    context.fillStyle = '#000000';
    context.fillRect(0, 0, 800, 400);
    const picture = composeBeer(wide, false);

    expect(colourAt(picture.square, 200, 5)).toBe('#ffffff');
    expect(colourAt(picture.square, 200, 200)).toBe('#000000');
  });
});

describe("the library's JPEGs", () => {
  const squareOf = async () => composeBeer(await decodeImage(beerPng), false).square;

  it('are the picture and its thumbnail, in the sizes and settings the tap takes', async () => {
    const { picture, thumbnail } = await libraryPictures(await squareOf());

    expect(picture.length).toBeLessThanOrEqual(70 * 1024);
    expect(thumbnail.length).toBeLessThanOrEqual(16 * 1024);

    for (const [jpeg, size] of [
      [picture, 400],
      [thumbnail, 200],
    ] as const) {
      const metadata = await sharp(jpeg).metadata();

      expect(metadata).toMatchObject({ format: 'jpeg', width: size, height: size });
      expect(metadata.isProgressive).toBe(false);
      expect(metadata.exif).toBeUndefined();
      expect(metadata.icc).toBeUndefined();
    }
  });

  it('are the same bytes each time for the same picture, so the tap finds it already saved', async () => {
    const first = await libraryPictures(await squareOf());
    const second = await libraryPictures(await squareOf());

    expect(first.picture.equals(second.picture)).toBe(true);
    expect(first.thumbnail.equals(second.thumbnail)).toBe(true);
  });

  // A beer's ID on the tap is its JPEG's CRC-32. If an upgrade of sharp (or of
  // @napi-rs/canvas, which composes it) changes these bytes, every beer saved
  // before it is no longer recognised, and asking for it again saves it again.
  // If this fails after an upgrade, take the upgrade only knowing that; then
  // record the new CRC-32 here.
  it('have the CRC-32 recorded with sharp 0.35.5 and @napi-rs/canvas 1.2.1', async () => {
    const { picture } = await libraryPictures(await squareOf());

    expect(crc32(picture)).toBe('a05d7d65');
  });

  it('turn away a picture that won’t fit at the lowest quality', async () => {
    const square = await squareOf();
    const image = sharp(Buffer.from(square.buffer), {
      raw: { width: 400, height: 400, channels: 4 },
    }).removeAlpha();

    await expect(jpegOf(image, 1_000)).rejects.toThrow('the picture is too detailed to save');
  });
});
