// Searches KegLand for a beer as the beer command will, fetches the top
// product's picture, and composes it as the beer command will, writing the
// pictures to out/ (ignored by Git) without sending anything to a tap: to see
// what a name finds, such as one written the way Whisper might hear it, and how
// it will look.
//
// Usage (from app/):
//   pnpm --dir voice-service dev:search sour batch kids
//
// It writes, for the square and for the whole screen (a tap with no laser on
// purpose), <name>-square.png and <name>-whole.png as composed, each with a
// -panel.png in the panel's six colours, and <name>-library.jpg and
// <name>-thumbnail.jpg as the library gets them.
//
// Each run is one search and one picture from KegLand, so it's not for loops.
import zlib from 'node:zlib';

import { IMAGE_SIZE, SCREEN_HEIGHT } from '@chromeq/davbar-web/screen';

import { composeBeer, decodeImage, libraryPictures } from '../src/beer-picture.ts';
import { fetchProductImage, searchKegLand, searchUrl } from '../src/kegland.ts';
import { FetchError } from '../src/safe-fetch.ts';
import { outDirectory, writeFile, writePicture } from './pictures.ts';

const query = process.argv.slice(2).join(' ').trim();

if (!query) {
  console.error('Usage: pnpm --dir voice-service dev:search <beer name>');
  process.exit(2);
}

const milliseconds = (started: number) => `${Math.round(performance.now() - started)}ms`;
const name =
  query
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'beer';

try {
  console.log(`Searching KegLand for "${query}": ${searchUrl(query).href}`);
  let started = performance.now();
  const product = await searchKegLand(query);

  if (!product) {
    console.log(`KegLand found no product with a picture, in ${milliseconds(started)}.`);
    process.exit(1);
  }

  console.log(`Top product, in ${milliseconds(started)}: ${product.title}`);
  console.log(`Its picture: ${product.imageUrl.href}`);
  started = performance.now();
  const image = await fetchProductImage(product);

  console.log(
    `Fetched it 800 wide, in ${milliseconds(started)}: ${image.contentType}, ${image.bytes.length.toLocaleString('en-AU')} bytes.`
  );

  const decoded = await decodeImage(image.bytes);
  const square = composeBeer(decoded, false);
  const whole = composeBeer(decoded, true);

  writePicture(`${name}-square`, square.square, square.bytes, IMAGE_SIZE, IMAGE_SIZE);
  writePicture(
    `${name}-whole`,
    whole.whole ?? whole.square,
    whole.bytes,
    IMAGE_SIZE,
    SCREEN_HEIGHT
  );

  const { picture, thumbnail } = await libraryPictures(square.square);
  const id = zlib.crc32(picture).toString(16).padStart(8, '0');

  writeFile(`${name}-library.jpg`, picture);
  writeFile(`${name}-thumbnail.jpg`, thumbnail);
  console.log(
    `For the library: the picture ${picture.length.toLocaleString('en-AU')} bytes (ID ${id}), the thumbnail ${thumbnail.length.toLocaleString('en-AU')} bytes.`
  );
  console.log(`Pictures written to ${outDirectory}, starting ${name}-.`);
} catch (error) {
  if (!(error instanceof FetchError)) {
    throw error;
  }

  console.log(`It didn't work (${error.failure}): ${error.message}`);
  process.exitCode = 1;
}
