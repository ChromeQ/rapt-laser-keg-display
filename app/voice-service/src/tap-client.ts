// Asking a tap for its status, sending it a picture, saving a beer to its
// library, and reading its library and a beer's files. Each request:
// - has its own connection (agent: false), so none is kept open to the tap
//   between requests;
// - never follows a redirect (node:http doesn't);
// - has a time limit, and stops at the request's deadline, if it's given one;
// - stops reading an answer that's bigger than any the tap gives.
// The taps have no authentication (docs/plans/2026-12-voice-service.md).
import http from 'node:http';

import { MAX_PICTURE_BYTES, readTapLibrary, type TapLibrary } from '@chromeq/davbar-web/library';
import {
  readPictureSource,
  sourceText,
  type PictureSource,
} from '@chromeq/davbar-web/picture-source';
import { isPictureSize } from '@chromeq/davbar-web/screen';
import { MAX_LINES_BYTES, readTextLines, type TextLine } from '@chromeq/davbar-web/text-lines';

import type { Tap } from './taps.ts';

// Each step's own limit (docs/plans/2026-12-voice-service.md, Deadline, and
// docs/plans/2026-12-library-names.md, Voice service). The request's deadline
// can stop it sooner. list is GET /library, file a beer's picture or thumbnail,
// and lines its lines of text.
export const TAP_LIMITS = {
  status: 5_000,
  image: 15_000,
  library: 15_000,
  list: 5_000,
  file: 10_000,
  lines: 5_000,
};

export type TapStep = keyof typeof TAP_LIMITS;

// The tap's answers are a few KiB of JSON, a library picture of at most 70
// KiB, or a beer's lines of at most 4 KiB.
const MAX_ANSWER_BYTES: Record<TapStep, number> = {
  status: 64 * 1024,
  image: 64 * 1024,
  library: 64 * 1024,
  list: 64 * 1024,
  file: MAX_PICTURE_BYTES,
  lines: MAX_LINES_BYTES,
};

// Why a request to a tap didn't work:
// - unreachable: no connection, the connection dropped, or no answer within the
//   step's limit;
// - refused: the tap answered, with an error or something unreadable;
// - timed-out: the request's deadline passed first.
export type TapFailure = 'unreachable' | 'refused' | 'timed-out';

export class TapError extends Error {
  readonly failure: TapFailure;
  readonly step: TapStep;

  constructor(failure: TapFailure, step: TapStep, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'TapError';
    this.failure = failure;
    this.step = step;
  }
}

export type TapStatus = {
  // No laser on purpose, so the picture is the whole 400 x 600 screen rather
  // than the 400 x 400 square (docs/display.md, No laser on purpose).
  noLaser: boolean;
  // How the tap's picture was drawn, if the web app or this service drew it, or
  // which library beer it is (beerOnScreen).
  source: PictureSource | null;
};

export type TapOptions = {
  // The request's deadline (docs/plans/2026-12-voice-service.md, Deadline).
  signal?: AbortSignal;
  // The step's own limit, if not TAP_LIMITS's, such as a short one for a test.
  limitMs?: number;
};

type Call = {
  method: 'GET' | 'POST';
  path: string;
  query?: URLSearchParams;
  headers?: http.OutgoingHttpHeaders;
  body?: Uint8Array;
};

type Answer = { status: number; body: Buffer };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

const call = (tap: Tap, step: TapStep, request: Call, options: TapOptions): Promise<Answer> => {
  const limitMs = options.limitMs ?? TAP_LIMITS[step];
  const limit = AbortSignal.timeout(limitMs);
  const signal = options.signal ? AbortSignal.any([options.signal, limit]) : limit;
  const url = new URL(request.path, tap.url);

  if (request.query) {
    url.search = request.query.toString();
  }

  return new Promise((resolve, reject) => {
    const fail = (error: unknown) => {
      const [failure, message]: [TapFailure, string] = options.signal?.aborted
        ? ['timed-out', `The request's deadline passed before ${tap.deviceName} answered.`]
        : limit.aborted
          ? ['unreachable', `${tap.deviceName} didn't answer within ${limitMs / 1000}s.`]
          : ['unreachable', `Couldn't reach ${tap.deviceName} (${reason(error)}).`];

      reject(new TapError(failure, step, message, { cause: error }));
    };

    const outgoing = http.request(
      url,
      { method: request.method, headers: request.headers, agent: false, signal },
      (incoming) => {
        const chunks: Buffer[] = [];
        let size = 0;

        incoming.on('data', (chunk: Buffer) => {
          size += chunk.length;

          if (size > MAX_ANSWER_BYTES[step]) {
            reject(
              new TapError(
                'refused',
                step,
                `${tap.deviceName}'s answer was over ${MAX_ANSWER_BYTES[step]} bytes.`
              )
            );
            outgoing.destroy();

            return;
          }

          chunks.push(chunk);
        });
        incoming.on('end', () =>
          resolve({ status: incoming.statusCode ?? 0, body: Buffer.concat(chunks) })
        );
        incoming.on('error', fail);
      }
    );

    outgoing.on('error', fail);
    outgoing.end(request.body);
  });
};

// The answer as a JSON object, or a refusal naming what came instead.
const readJson = (tap: Tap, step: TapStep, answer: Answer): Record<string, unknown> => {
  let value: unknown;

  try {
    value = JSON.parse(answer.body.toString('utf8'));
  } catch {
    value = null;
  }

  if (!isObject(value)) {
    throw new TapError(
      'refused',
      step,
      `${tap.deviceName} answered with status ${answer.status}, and not with JSON.`
    );
  }

  return value;
};

// GET /status, for the layout, and how and when the tap's picture was drawn.
export const getTapStatus = async (tap: Tap, options: TapOptions = {}): Promise<TapStatus> => {
  const answer = await call(tap, 'status', { method: 'GET', path: '/status' }, options);

  if (answer.status !== 200) {
    throw new TapError(
      'refused',
      'status',
      `${tap.deviceName} answered GET /status with status ${answer.status}.`
    );
  }

  const status = readJson(tap, 'status', answer);
  const image = isObject(status.image) ? status.image : {};

  return {
    // Firmware from before the whole screen has no noLaser, and only the square.
    noLaser: status.noLaser === true,
    source: readPictureSource(image.source),
  };
};

// POST /image: the picture in the panel's colours, 80,000 bytes for the square or
// 120,000 for the whole screen, with how it was drawn, if it fits
// (sourceText). The tap answers before it redraws, which takes about 22s.
export const postTapImage = async (
  tap: Tap,
  bytes: Uint8Array,
  source: PictureSource | null,
  options: TapOptions = {}
) => {
  if (!isPictureSize(bytes.length)) {
    throw new Error(`A picture is 80,000 or 120,000 bytes, not ${bytes.length}.`);
  }

  const query = new URLSearchParams();
  const text = source && sourceText(source);

  if (text) {
    query.set('source', text);
  }

  const answer = await call(
    tap,
    'image',
    {
      method: 'POST',
      path: '/image',
      query,
      // The tap reads the picture's size from Content-Length, so it's sent
      // whole, never in chunks.
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length },
      body: bytes,
    },
    options
  );
  const result = readJson(tap, 'image', answer);

  if (answer.status !== 200 || result.success !== true) {
    throw new TapError(
      'refused',
      'image',
      typeof result.message === 'string' && result.message.trim()
        ? result.message.trim()
        : `${tap.deviceName} answered POST /image with status ${answer.status}.`
    );
  }
};

// What became of a beer sent to the library: saved; already there, so marked
// shown again; or not saved, as the library is full or for the tap's reason.
export type LibrarySave =
  | { outcome: 'saved' | 'already-saved'; id: string }
  | { outcome: 'full' | 'failed'; message: string };

export type LibraryOptions = TapOptions & {
  // The beer's name, if it has one. It names a beer the tap has without one,
  // but never renames one.
  name?: string;
  // The beer's lines of text, as linesText gives them: they replace the tap's
  // copy's, "[]" taking them away. Left out, the copy keeps its own.
  lines?: string;
};

// POST /library: the beer's name and lines, then its picture and thumbnail,
// both JPEGs, in a form as the web app sends them (saveBeer in
// app/web/src/library.ts). The tap tells the pictures apart by their file names,
// and makes the beer's ID from the picture's CRC-32. Throws only when the tap
// can't be reached in time; any answer is a LibrarySave.
export const postTapLibrary = async (
  tap: Tap,
  picture: Uint8Array,
  thumbnail: Uint8Array,
  options: LibraryOptions = {}
): Promise<LibrarySave> => {
  const form = new FormData();

  // The text parts first, so the tap has them before the pictures.
  if (options.name) {
    form.append('name', options.name);
  }

  if (options.lines !== undefined) {
    form.append('lines', options.lines);
  }

  form.append('image', new Blob([new Uint8Array(picture)], { type: 'image/jpeg' }), 'image.jpg');
  form.append(
    'thumbnail',
    new Blob([new Uint8Array(thumbnail)], { type: 'image/jpeg' }),
    'thumbnail.jpg'
  );

  // The form as bytes, so it goes with its length, as the tap checks it has room.
  const request = new Request('http://form.invalid/', { method: 'POST', body: form });
  const body = new Uint8Array(await request.arrayBuffer());
  const answer = await call(
    tap,
    'library',
    {
      method: 'POST',
      path: '/library',
      headers: {
        'Content-Type': request.headers.get('content-type') ?? '',
        'Content-Length': body.length,
      },
      body,
    },
    options
  );
  let result: Record<string, unknown>;

  try {
    result = readJson(tap, 'library', answer);
  } catch (error) {
    return { outcome: 'failed', message: (error as Error).message };
  }

  if (answer.status === 200 && result.success === true && typeof result.id === 'string') {
    return { outcome: result.saved === true ? 'saved' : 'already-saved', id: result.id };
  }

  const message =
    typeof result.message === 'string' && result.message.trim()
      ? result.message.trim()
      : `${tap.deviceName} answered POST /library with status ${answer.status}.`;

  return { outcome: result.full === true ? 'full' : 'failed', message };
};

// A tap with no library, as its firmware is from before there was one: GET
// /library is 404. It keeps no beers, so no lines to lose.
export class NoLibraryError extends TapError {
  constructor(tap: Tap) {
    super('refused', 'list', `${tap.deviceName} answered GET /library with status 404.`);
    this.name = 'NoLibraryError';
  }
}

// GET /library: the tap's beers, each with its ID, name and when it was last
// shown.
export const getTapLibrary = async (tap: Tap, options: TapOptions = {}): Promise<TapLibrary> => {
  const answer = await call(tap, 'list', { method: 'GET', path: '/library' }, options);

  if (answer.status === 404) {
    throw new NoLibraryError(tap);
  }

  if (answer.status !== 200) {
    throw new TapError(
      'refused',
      'list',
      `${tap.deviceName} answered GET /library with status ${answer.status}.`
    );
  }

  const library = readTapLibrary(tap, readJson(tap, 'list', answer));

  if (!library) {
    throw new TapError('refused', 'list', `${tap.deviceName}'s library list couldn't be read.`);
  }

  return library;
};

const BEER_ID = /^[0-9a-f]{8}$/;

// A beer's JPEG from the tap's library: its picture (400 x 400) or thumbnail
// (200 x 200), as the tap keeps them.
export const getBeerFile = async (
  tap: Tap,
  id: string,
  file: 'picture' | 'thumbnail',
  options: TapOptions = {}
): Promise<Buffer> => {
  if (!BEER_ID.test(id)) {
    throw new Error(`A beer's ID is 8 hexadecimal digits, not ${JSON.stringify(id)}.`);
  }

  const path = `/library/${id}${file === 'picture' ? '.jpg' : '.thumb.jpg'}`;
  const answer = await call(tap, 'file', { method: 'GET', path }, options);

  if (answer.status !== 200) {
    throw new TapError(
      'refused',
      'file',
      `${tap.deviceName} answered GET ${path} with status ${answer.status}.`
    );
  }

  return answer.body;
};

// A beer's lines of text from the tap's library, leaving out any that break the
// rules (readTextLines). Only asked for when the library says the beer has lines
// (TapBeer's lines), so a 404 is a failure too, not none: sending the beer
// without them would wipe the ones it has.
export const getBeerLines = async (
  tap: Tap,
  id: string,
  options: TapOptions = {}
): Promise<TextLine[]> => {
  if (!BEER_ID.test(id)) {
    throw new Error(`A beer's ID is 8 hexadecimal digits, not ${JSON.stringify(id)}.`);
  }

  const path = `/library/${id}.lines`;
  const answer = await call(tap, 'lines', { method: 'GET', path }, options);

  if (answer.status !== 200) {
    throw new TapError(
      'refused',
      'lines',
      `${tap.deviceName} answered GET ${path} with status ${answer.status}.`
    );
  }

  let value: unknown;

  try {
    value = JSON.parse(answer.body.toString('utf8'));
  } catch {
    value = null;
  }

  if (!Array.isArray(value)) {
    throw new TapError('refused', 'lines', `${tap.deviceName}'s lines for ${id} couldn't be read.`);
  }

  return readTextLines(value);
};
