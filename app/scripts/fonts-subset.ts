// Trims the web app's fonts to what its pages need, so they're carried inside the
// pages instead of loaded from Google Fonts:
// - Roboto, in both pages. The setup page is opened on a phone joined to the tap's
//   own Wi-Fi, which has no internet, and text mode draws with it.
// - Permanent Marker, in the app page only, for the keg states' chalk writing
//   (see web/src/keg-states.ts), and lines of text.
// - Gelasio and Cousine, in the app page only, for lines of text and text mode.
//
// Usage (from app/): pnpm fonts:subset
// Run it after changing the fonts or the characters below, and commit the
// generated files. Roboto, Gelasio and Cousine are under the SIL Open Font
// License and Permanent Marker under the Apache License 2.0; each file keeps its
// copyright and license entries. Each file is checked to have every character
// the lines' rules let it draw, as the source fonts may not.
import fs from 'node:fs';
import path from 'node:path';

import { create as createFont, type Font } from 'fontkit';
import subsetFont from 'subset-font';

import { repositoryDirectory } from './device-config.ts';
import { textCharacters } from '../web/src/font-characters.ts';
import { chalkCharacters } from './keg-lines.ts';

// Copyright, license and license URL
const licenseNameIds = [0, 13, 14];

const appDirectory = path.join(repositoryDirectory, 'app');

const fonts = [
  {
    // One variable font with the weights the pages use. Text mode draws at 400.
    source: '@fontsource-variable/roboto/files/roboto-latin-wght-normal.woff2',
    output: 'web/src/fonts/roboto.woff2',
    characters: textCharacters,
    variationAxes: { wght: { min: 400, max: 700 } },
  },
  {
    // A variable font already, 400 to 700.
    source: '@fontsource-variable/gelasio/files/gelasio-latin-wght-normal.woff2',
    output: 'web/src/fonts/gelasio.woff2',
    characters: textCharacters,
  },
  {
    source: '@fontsource/cousine/files/cousine-latin-400-normal.woff2',
    output: 'web/src/fonts/cousine.woff2',
    characters: textCharacters,
  },
  {
    source: '@fontsource/cousine/files/cousine-latin-700-normal.woff2',
    output: 'web/src/fonts/cousine-bold.woff2',
    characters: textCharacters,
  },
  {
    // Only what the keg lines may use (see keg-lines.ts), as its hand-drawn
    // letters are big: with Latin-1 it would be 26 KB rather than 18 KB.
    source: '@fontsource/permanent-marker/files/permanent-marker-latin-400-normal.woff2',
    output: 'web/src/fonts/permanent-marker.woff2',
    characters: chalkCharacters,
  },
];

for (const font of fonts) {
  const sourcePath = path.join(appDirectory, 'node_modules', font.source);
  const outputPath = path.join(appDirectory, font.output);
  const source = fs.readFileSync(sourcePath);
  const subset = await subsetFont(source, font.characters, {
    targetFormat: 'woff2',
    ...(font.variationAxes ? { variationAxes: font.variationAxes } : {}),
    preserveNameIds: licenseNameIds,
  });

  const made = createFont(subset) as Font;
  const missing = [...font.characters].filter(
    (character) => !made.hasGlyphForCodePoint(character.codePointAt(0)!)
  );

  if (missing.length > 0) {
    throw new Error(`${font.output} has no ${missing.join(' ')}`);
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, subset);

  console.log(
    `${path.relative(repositoryDirectory, outputPath)}: ${subset.length} bytes ` +
      `(from ${source.length})`
  );
}
