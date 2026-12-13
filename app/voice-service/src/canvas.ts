// Drawing in Node with @napi-rs/canvas, which draws with Skia as Chrome does, so
// the web app's own drawing code (drawKegState, drawImageInSquare) runs here
// unchanged, with the web app's own fonts.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GlobalFonts, type SKRSContext2D } from '@napi-rs/canvas';

// The web app's fonts (app/web/src/fonts), under the family names and with the
// descriptors its pages give them in @font-face (app.style.css and
// common.style.css), as the drawing code asks for them by name and weight. Roboto
// and Gelasio are variable fonts: their weight range lets a 700 take the font's
// bold, as in the browser. Cousine has a file for each weight.
export const FONTS = [
  { file: 'permanent-marker.woff2', family: 'Permanent Marker', weight: '400' },
  { file: 'roboto.woff2', family: 'Roboto', weight: '400 700' },
  { file: 'gelasio.woff2', family: 'Gelasio', weight: '400 700' },
  { file: 'cousine.woff2', family: 'Cousine', weight: '400' },
  { file: 'cousine-bold.woff2', family: 'Cousine', weight: '700' },
];

// The web app's fonts folder, found through its package, for running from the
// repo (the tests and scripts). The container has its own copy of the fonts.
export const webFontsDirectory = () =>
  path.dirname(fileURLToPath(import.meta.resolve('@chromeq/davbar-web/fonts/roboto.woff2')));

let registered = false;

// Before drawing; only the first call registers them. fontsDirectory holds the
// files above. Whether a family is known (GlobalFonts.has) isn't checked instead,
// as a machine with Roboto installed would then draw with its own.
export const registerFonts = (fontsDirectory: string) => {
  if (registered) {
    return;
  }

  for (const font of FONTS) {
    const file = path.join(fontsDirectory, font.file);
    const key = GlobalFonts.registerFromPath(file, font.family, {
      weight: font.weight,
      style: 'normal',
    });

    if (!key) {
      throw new Error(`Couldn't load the font ${file}.`);
    }
  }

  registered = true;
};

// The drawing code is typed for the browser's canvas. @napi-rs/canvas's context
// has everything it uses (keg-picture.test.ts draws with it), but isn't the same
// type, so it's cast here, and only here.
export const pageContext = (context: SKRSContext2D) =>
  context as unknown as CanvasRenderingContext2D;
