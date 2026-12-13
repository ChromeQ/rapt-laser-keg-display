// A tap with beers in its library, for the tests of the commands that read
// one: GET /library, and each beer's picture, thumbnail and lines, as the
// firmware answers them.
import sharp from 'sharp';

import { SAVED, tapReplies, type Received, type Reply } from './fake-tap.ts';

// A library picture and thumbnail as a tap keeps them.
export const PICTURE = await sharp({
  create: { width: 400, height: 400, channels: 3, background: { r: 200, g: 120, b: 40 } },
})
  .jpeg()
  .toBuffer();
export const THUMBNAIL = await sharp(PICTURE).resize(200, 200).jpeg().toBuffer();

// A beer in the tap's library, with the lines it keeps, if any.
export type FakeBeer = {
  id: string;
  name: string | null;
  shownAt: string | null;
  lines?: unknown[];
};

export type LibraryTapOptions = {
  // false: the beers' files aren't there (404).
  files?: boolean;
  picture?: Uint8Array;
  // The answer for a beer's lines, if not its own.
  linesReply?: Reply;
  // As tapReplies.
  noLaser?: boolean;
  source?: string | null;
  updated?: string | null;
  library?: Reply;
};

// GET /library lists the beers, each with lines: true when it keeps some, and
// anything else is answered as tapReplies.
export const libraryTap =
  (
    beers: FakeBeer[],
    {
      files = true,
      picture = PICTURE,
      linesReply,
      noLaser = false,
      source = null,
      updated = null,
      library = SAVED,
    }: LibraryTapOptions = {}
  ) =>
  (request: Received): Reply => {
    const { pathname } = request.url;

    if (request.method === 'GET' && pathname === '/library') {
      return {
        json: {
          capacity: 30,
          count: beers.length,
          beers: beers.map(({ lines, ...beer }) => ({ ...beer, lines: lines !== undefined })),
        },
      };
    }

    const file = /^\/library\/([0-9a-f]{8})(\.thumb\.jpg|\.jpg|\.lines)$/.exec(pathname);
    const beer = file && beers.find((each) => each.id === file[1]);
    const notFound: Reply = { status: 404, json: { success: false, message: 'Not found.' } };

    if (request.method === 'GET' && file) {
      if (file[2] === '.lines') {
        return linesReply ?? (beer?.lines ? { json: beer.lines } : notFound);
      }

      return files && beer
        ? {
            bytes: file[2] === '.thumb.jpg' ? THUMBNAIL : picture,
            headers: { 'Content-Type': 'image/jpeg' },
          }
        : notFound;
    }

    return tapReplies({ noLaser, source, updated, library })(request);
  };
