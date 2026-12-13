// Writes the keg-state pictures the voice service draws to out/, to compare with
// the web app's: both states, on the square and the whole screen, each as drawn
// and as the panel shows it in its six colours. Then a made-up beer with lines of
// text over it (app/web/src/text-lines.ts): the ABV line, and a name above and
// below, on both.
//
// Each uses its list's first line from config/keg-lines.json and the date 9 Nov
// 2026. To draw the same in the web app (pnpm dev), pick the keg state in the
// Library, choose 9 Nov in its date field, and type the line. The whole screen is
// for a tap with no laser on purpose.
//
// Usage (from app/): pnpm --dir voice-service samples
import fs from 'node:fs';

import { KEG_STATES } from '@chromeq/davbar-web/keg-states';
import { abvLine, type TextLine } from '@chromeq/davbar-web/text-lines';
import { loadKegLines } from 'davbar-keg-display/keg-lines';

import { composeBeer, decodeImage } from '../src/beer-picture.ts';
import { registerFonts, webFontsDirectory } from '../src/canvas.ts';
import { drawKegPicture } from '../src/keg-picture.ts';
import { outDirectory, writePicture } from './pictures.ts';

const date = new Date(2026, 10, 9, 12);

registerFonts(webFontsDirectory());
const lines = loadKegLines();

for (const state of KEG_STATES) {
  const line = lines[state][0] ?? '';

  for (const wholeScreen of [false, true]) {
    const picture = drawKegPicture(state, line, date, wholeScreen);
    const name = `keg-${state}-${wholeScreen ? 'whole' : 'square'}`;

    writePicture(name, picture.pixels, picture.bytes, picture.width, picture.height);
    console.log(`${name}: "${line}", ${picture.bytes.length} bytes for the tap`);
  }
}

const beer = await decodeImage(
  fs.readFileSync(new URL('../tests/fixtures/beer.png', import.meta.url))
);
const named = (text: string, y: number): TextLine => ({
  text,
  align: 'centre',
  y,
  size: 48,
  font: 'Permanent Marker',
  bold: false,
  colour: 'red',
  outline: 'white',
  thickness: 'normal',
});
const beerLines = [
  named('Berlin', 0),
  named('Lager', 1),
  { ...abvLine(5.2), align: 'right', y: 0.5 },
];

for (const wholeScreen of [false, true]) {
  const picture = composeBeer(beer, wholeScreen, beerLines as TextLine[]);
  const name = `beer-lines-${wholeScreen ? 'whole' : 'square'}`;
  const height = wholeScreen ? 600 : 400;

  writePicture(name, picture.whole ?? picture.square, picture.bytes, 400, height);
  console.log(`${name}: ${beerLines.length} lines, ${picture.bytes.length} bytes for the tap`);
}

console.log(`Written to ${outDirectory}`);
