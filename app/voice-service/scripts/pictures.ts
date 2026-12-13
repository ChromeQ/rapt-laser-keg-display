// Writing pictures to out/ (ignored by Git) for the scripts: as drawn, and as
// the panel shows them in its six colours.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { decodeSpectra6 } from '@chromeq/davbar-spectra6';
import { createCanvas, ImageData } from '@napi-rs/canvas';

export const outDirectory = fileURLToPath(new URL('../out', import.meta.url));

// A PNG of pixels, 4 bytes a pixel (red, green, blue, alpha).
export const png = (pixels: Uint8ClampedArray, width: number, height: number) => {
  const canvas = createCanvas(width, height);
  canvas.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0);

  return canvas.encodeSync('png');
};

// The tap's bytes as the panel shows them, 4 bytes a pixel.
export const panelPixels = (bytes: Uint8Array, width: number, height: number) => {
  const rgb = decodeSpectra6(bytes, width, height).pixels;
  const rgba = new Uint8ClampedArray(width * height * 4);

  for (let pixel = 0; pixel < width * height; pixel++) {
    rgba.set(rgb.subarray(pixel * 3, pixel * 3 + 3), pixel * 4);
    rgba[pixel * 4 + 3] = 255;
  }

  return rgba;
};

const write = (name: string, bytes: Uint8Array) => {
  fs.mkdirSync(outDirectory, { recursive: true });
  fs.writeFileSync(path.join(outDirectory, name), bytes);
};

// name.png as drawn, and name-panel.png from the bytes the tap takes.
export const writePicture = (
  name: string,
  pixels: Uint8ClampedArray,
  bytes: Uint8Array,
  width: number,
  height: number
) => {
  write(`${name}.png`, png(pixels, width, height));
  write(`${name}-panel.png`, png(panelPixels(bytes, width, height), width, height));
};

export const writeFile = write;
