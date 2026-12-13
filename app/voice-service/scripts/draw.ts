// Draws a keg state as the service does, and writes it to stdout as a PNG in the
// panel's six colours: to check the service's image draws where it runs, such
// as on the Pi, with no tap and no network.
//
// Usage, in the container (docs/voice-service.md):
//   docker compose run --rm voice-service node dist/draw.js empty > keg-empty.png
// or from app/:
//   pnpm --dir voice-service exec tsx scripts/draw.ts ready whole > keg-ready.png
//
// empty or ready, then square (the default) or whole, for a tap with no laser on
// purpose. The line is the first in config/keg-lines.json, dated today.
import path from 'node:path';

import { dateLine, KEG_STATES, type KegState } from '@chromeq/davbar-web/keg-states';
import { loadKegLines } from 'davbar-keg-display/keg-lines';

import { registerFonts } from '../src/canvas.ts';
import { drawKegPicture } from '../src/keg-picture.ts';
import { readDirectories } from '../src/settings.ts';
import { panelPixels, png } from './pictures.ts';

const [state = '', layout = 'square'] = process.argv.slice(2);
const usage = 'Usage: node dist/draw.js empty|ready [square|whole] > keg.png';

if (!KEG_STATES.includes(state as KegState) || !['square', 'whole'].includes(layout)) {
  console.error(usage);
  process.exit(2);
}

if (process.stdout.isTTY) {
  console.error(`The PNG goes to a file, not the terminal.\n${usage}`);
  process.exit(2);
}

const { configDirectory, fontsDirectory } = readDirectories(process.env);

registerFonts(fontsDirectory);
const line = loadKegLines(path.join(configDirectory, 'keg-lines.json'))[state as KegState][0] ?? '';
const date = new Date();
const picture = drawKegPicture(state as KegState, line, date, layout === 'whole');

process.stdout.write(
  png(panelPixels(picture.bytes, picture.width, picture.height), picture.width, picture.height)
);
console.error(
  `Drew "${line}", ${dateLine(state as KegState, date)}, ${picture.width} x ${picture.height}: ${picture.bytes.length.toLocaleString('en-AU')} bytes for the tap.`
);
