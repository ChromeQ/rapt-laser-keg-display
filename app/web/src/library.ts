// The beer library: each tap keeps the beers it has shown (see
// esp32/src/LibraryManager.h), and the web app shows them from every tap in one
// grid, each beer once. A beer's ID is its JPEG's CRC-32, so a copy on another tap
// has the same ID.
import { isObject, readDeviceJson } from './device-json';
import type { TapLink } from './device-config';
import type { PictureSource } from './picture-source';
import { tapCredentials, tapTimeout, tapUrl, thisPage } from './tap-url';
import { readTextLines, type TextLine } from './text-lines';

// The tap's limits (esp32/lib/BeerLibrary/BeerLibrary.h)
export const MAX_PICTURE_BYTES = 70 * 1024;
export const MAX_THUMBNAIL_BYTES = 16 * 1024;
export const THUMBNAIL_SIZE = 200;

export type TapBeer = {
  id: string;
  // Its name on that tap, or null if it has none.
  name: string | null;
  // Whether that tap keeps lines of text with it (text-lines.ts).
  lines: boolean;
  // When it was last shown on that tap, or null if the tap's clock wasn't set.
  shownAt: string | null;
};

export type TapLibrary = {
  tap: TapLink;
  beers: TapBeer[];
  capacity: number;
};

// A beer in the grid: its name, the taps that have it, and where and when it was
// last shown. linesFrom is the tap to fetch its lines from: they're the lines of
// the copy shown last, so null when that copy has none.
export type LibraryBeer = {
  id: string;
  name: string | null;
  lastShown: { tap: TapLink; at: string | null };
  taps: TapLink[];
  linesFrom: TapLink | null;
};

// A tap's firmware from before names leaves name out: no name. Before lines,
// lines: none.
const isTapBeer = (
  value: unknown
): value is Omit<TapBeer, 'name' | 'lines'> & { name?: string | null; lines?: boolean } =>
  isObject(value) &&
  typeof value.id === 'string' &&
  /^[0-9a-f]{8}$/.test(value.id) &&
  (typeof value.name === 'string' || value.name === null || value.name === undefined) &&
  (typeof value.lines === 'boolean' || value.lines === undefined) &&
  (typeof value.shownAt === 'string' || value.shownAt === null);

// Whether a showing at a came after one at b. A time that isn't known is the
// earliest.
const shownAfter = (a: string | null, b: string | null) => a !== null && (b === null || a > b);

// Every beer once, last shown first. Beers shown before a tap's clock was set go
// last. A beer renamed while one of its taps was off has a different name there,
// so its name is the one on the copy shown last that has a name. Its lines are
// the copy shown last's, even none, as each showing keeps the lines it had.
export const mergeLibraries = (libraries: TapLibrary[]): LibraryBeer[] => {
  const beers = new Map<string, LibraryBeer>();
  // When the copy each name came from was shown
  const namedAt = new Map<string, string | null>();

  for (const library of libraries) {
    for (const beer of library.beers) {
      const known = beers.get(beer.id);
      const takesName =
        beer.name !== null &&
        (!namedAt.has(beer.id) || shownAfter(beer.shownAt, namedAt.get(beer.id) ?? null));

      if (takesName) {
        namedAt.set(beer.id, beer.shownAt);
      }

      if (!known) {
        beers.set(beer.id, {
          id: beer.id,
          name: beer.name,
          lastShown: { tap: library.tap, at: beer.shownAt },
          taps: [library.tap],
          linesFrom: beer.lines ? library.tap : null,
        });
        continue;
      }

      known.taps.push(library.tap);

      if (takesName) {
        known.name = beer.name;
      }

      if (shownAfter(beer.shownAt, known.lastShown.at)) {
        known.lastShown = { tap: library.tap, at: beer.shownAt };
        known.linesFrom = beer.lines ? library.tap : null;
      }
    }
  }

  return [...beers.values()].sort((a, b) => {
    if (a.lastShown.at !== b.lastShown.at) {
      if (a.lastShown.at === null) return 1;
      if (b.lastShown.at === null) return -1;
      return a.lastShown.at > b.lastShown.at ? -1 : 1;
    }

    return a.id < b.id ? -1 : 1;
  });
};

// The tap to fetch a beer's files from: this one if it has it, as it answers
// fastest, otherwise the one that showed it last.
export const sourceTap = (beer: LibraryBeer, thisTapId: string) =>
  beer.taps.find((tap) => tap.deviceId === thisTapId) ?? beer.lastShown.tap;

// "Tap 2 · 10 Nov", or "Tap 2 · Mar 2025" for an earlier year, or just "Tap 2"
// when the date isn't known.
export const formatLastShown = (beer: LibraryBeer, now = new Date()) => {
  const { tap, at } = beer.lastShown;

  if (!at) {
    return tap.deviceName;
  }

  const date = new Date(at);
  const sameYear = date.getFullYear() === now.getFullYear();
  const text = date.toLocaleDateString(
    'en-AU',
    sameYear ? { day: 'numeric', month: 'short' } : { month: 'short', year: 'numeric' }
  );

  return `${tap.deviceName} · ${text}`;
};

// "Tap 2", "Tap 2 and Tap 3", or "Tap 1, Tap 2 and Tap 3".
export const namesText = (names: string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

// Where to ask a tap: this page's own tap by a relative address, so it works
// however the page was opened, and other taps the way this page was opened (by
// their .local address at home, tap-url.ts). In `pnpm dev` every tap is asked by
// its address, as there is no tap behind the dev server.
export const tapAddress = (tap: TapLink, thisTapId: string, path: string) =>
  tap.deviceId === thisTapId && !import.meta.env.DEV
    ? `/${path}`
    : `${tapUrl(tap, thisPage()).replace(/\/$/, '')}/${path}`;

// A beer's ID on a tap: its library JPEG's CRC-32, as the tap works it out
// (esp32/lib/BeerLibrary), so a picture can go to the tap with its beer's ID.
const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let crc = index;

  for (let bit = 0; bit < 8; bit++) {
    crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }

  return crc >>> 0;
});

export const beerIdOf = (picture: Uint8Array) => {
  let crc = 0xffffffff;

  for (const byte of picture) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  }

  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
};

// The beer on a tap's screen, from its library, or null. A beer goes to the tap
// with its ID as the picture's source (picture-source.ts), so the picture says
// which beer it is. Anything else, such as text, a keg state or a picture whose
// source didn't fit, isn't a beer, and nor is one the library no longer has, or
// never kept, as its library was full.
export const beerOnScreen = <Beer extends Pick<TapBeer, 'id'>>(
  beers: Beer[],
  source: PictureSource | null
): Beer | null =>
  source?.kind === 'beer' ? (beers.find((beer) => beer.id === source.id) ?? null) : null;

// A tap's answer to GET /library, or null if it isn't one. The voice service
// reads it too.
export const readTapLibrary = (tap: TapLink, result: unknown): TapLibrary | null => {
  if (
    !isObject(result) ||
    !Array.isArray(result.beers) ||
    !result.beers.every(isTapBeer) ||
    typeof result.capacity !== 'number'
  ) {
    return null;
  }

  return {
    tap,
    beers: result.beers.map((beer) => ({
      id: beer.id,
      name: beer.name ?? null,
      lines: beer.lines ?? false,
      shownAt: beer.shownAt,
    })),
    capacity: result.capacity,
  };
};

// A tap's beers. At home, taps that don't answer within a few seconds are left
// out (tapTimeout).
export const fetchTapLibrary = async (tap: TapLink, thisTapId: string): Promise<TapLibrary> => {
  const response = await fetch(tapAddress(tap, thisTapId, 'library'), {
    cache: 'no-store',
    credentials: tapCredentials(thisPage()),
    signal: AbortSignal.timeout(tapTimeout(6000, thisPage())),
  });

  if (!response.ok) {
    throw new Error(`${tap.deviceName} answered with status ${response.status}.`);
  }

  const library = readTapLibrary(tap, await readDeviceJson(response));

  if (!library) {
    throw new Error(`${tap.deviceName} returned an invalid response.`);
  }

  return library;
};

// A beer's picture or thumbnail. Browsers keep these for good, as a beer's
// files never change.
export const fetchBeerFile = async (
  tap: TapLink,
  thisTapId: string,
  id: string,
  file: 'picture' | 'thumbnail'
): Promise<Blob> => {
  const name = file === 'picture' ? `${id}.jpg` : `${id}.thumb.jpg`;
  const response = await fetch(tapAddress(tap, thisTapId, `library/${name}`), {
    credentials: tapCredentials(thisPage()),
    signal: AbortSignal.timeout(tapTimeout(15000, thisPage())),
  });

  if (!response.ok) {
    throw new Error(`${tap.deviceName} answered with status ${response.status}.`);
  }

  return response.blob();
};

// A beer's lines on a tap (GET /library/<id>.lines), leaving out any that break
// the rules. Only asked for when the library says the beer has lines, so a 404
// fails too: sending the beer without them would wipe the ones it has.
export const fetchBeerLines = async (
  tap: TapLink,
  thisTapId: string,
  id: string
): Promise<TextLine[]> => {
  const response = await fetch(tapAddress(tap, thisTapId, `library/${id}.lines`), {
    cache: 'no-store',
    credentials: tapCredentials(thisPage()),
    signal: AbortSignal.timeout(tapTimeout(6000, thisPage())),
  });

  if (!response.ok) {
    throw new Error(`${tap.deviceName} answered with status ${response.status}.`);
  }

  try {
    return readTextLines(JSON.parse(await response.text()));
  } catch {
    throw new Error(`${tap.deviceName} returned an invalid response.`);
  }
};

export type SaveResult =
  | { outcome: 'saved' | 'already-saved'; id: string }
  | { outcome: 'full' | 'failed'; message: string };

// Saves a beer to this page's tap, or marks it shown again if the tap has it.
// address is where to send it (see tapAddress). A name, if there is one, names
// a beer the tap has without one, but doesn't rename one (that's renameBeer).
// lines, as linesText gives them, replace the copy's, "[]" taking them away.
export const saveBeer = async (
  address: string,
  picture: Blob,
  thumbnail: Blob,
  name = '',
  lines: string | null = null
): Promise<SaveResult> => {
  const form = new FormData();

  // The text parts first, so the tap has them before the pictures.
  if (name) {
    form.append('name', name);
  }

  if (lines !== null) {
    form.append('lines', lines);
  }

  form.append('image', picture, 'image.jpg');
  form.append('thumbnail', thumbnail, 'thumbnail.jpg');

  try {
    const response = await fetch(address, { method: 'POST', body: form });
    const result = await readDeviceJson(response);

    if (response.ok && result.success === true && typeof result.id === 'string') {
      return { outcome: result.saved === true ? 'saved' : 'already-saved', id: result.id };
    }

    const message =
      typeof result.message === 'string' ? result.message : `status ${response.status}`;

    return { outcome: result.full === true ? 'full' : 'failed', message };
  } catch (error) {
    // fetch() fails with a TypeError when the tap can't be reached.
    return {
      outcome: 'failed',
      message:
        error instanceof Error && !(error instanceof TypeError)
          ? error.message
          : "the tap didn't answer.",
    };
  }
};

// Beers a tap removes in one request (esp32/lib/BeerLibrary/BeerLibrary.h): the
// tap restarts if one request holds it for 5s.
export const MAX_REMOVED_AT_ONCE = 10;

// Which of the chosen beers each tap has, so each is asked to remove only its own.
export const removalPlan = (libraries: TapLibrary[], ids: string[]) =>
  libraries
    .map((library) => ({
      tap: library.tap,
      ids: library.beers.map((beer) => beer.id).filter((id) => ids.includes(id)),
    }))
    .filter((plan) => plan.ids.length > 0);

// The items in batches of at most size.
export const inBatches = <T>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size)
  );

export type RemoveResult = {
  tap: TapLink;
  // The beers gone from the tap, whether removed now or already gone.
  removed: string[];
  // Why the rest weren't removed, or null if they all were.
  error: string | null;
};

// Why a request to a tap failed, to follow "Tap 2 couldn't remove them: ".
const failureOf = (error: unknown) => {
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return "it didn't answer in time.";
  }

  // fetch() fails with a TypeError when the tap can't be reached.
  return error instanceof Error && !(error instanceof TypeError)
    ? error.message
    : "it didn't answer.";
};

// Removes beers from one tap, a batch at a time, stopping at the first failure.
export const removeBeers = async (
  tap: TapLink,
  thisTapId: string,
  ids: string[]
): Promise<RemoveResult> => {
  const removed: string[] = [];

  for (const batch of inBatches(ids, MAX_REMOVED_AT_ONCE)) {
    try {
      const response = await fetch(tapAddress(tap, thisTapId, 'library/remove'), {
        method: 'POST',
        body: new URLSearchParams({ ids: batch.join(',') }),
        credentials: tapCredentials(thisPage()),
        signal: AbortSignal.timeout(tapTimeout(15000, thisPage())),
      });
      const result = await readDeviceJson(response);

      if (!response.ok || result.success !== true) {
        const message =
          typeof result.message === 'string' ? result.message : `status ${response.status}`;
        return { tap, removed, error: message };
      }

      removed.push(...batch);
    } catch (error) {
      return { tap, removed, error: failureOf(error) };
    }
  }

  return { tap, removed, error: null };
};

const sentenceCase = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

// "Removed 3 beers.", then any tap that couldn't remove them, and any that
// couldn't be reached, whose copies stay.
export const removalSummary = (results: RemoveResult[], unreachable: string[]) => {
  const removed = new Set(results.flatMap((result) => result.removed)).size;
  const parts = [
    removed > 0
      ? `Removed ${removed} ${removed === 1 ? 'beer' : 'beers'}.`
      : 'Nothing was removed.',
  ];

  for (const result of results) {
    if (result.error) {
      const what = result.removed.length > 0 ? 'them all' : 'them';
      parts.push(`${result.tap.deviceName} couldn't remove ${what}: ${sentenceCase(result.error)}`);
    }
  }

  if (unreachable.length > 0) {
    parts.push(`${namesText(unreachable)} couldn't be reached, so any copies there stay.`);
  }

  return parts.join(' ');
};

// A beer's name is at most this many characters (esp32/lib/BeerLibrary/BeerLibrary.h).
export const MAX_NAME_LENGTH = 40;

// A name as typed, made one the tap keeps: each run of spaces, tabs or line
// breaks one space, and none at either end. "" is no name.
export const tidyName = (text: string) => text.replace(/\s+/g, ' ').trim();

// Why the tap would turn a tidied name down, or null: it counts characters, not
// UTF-16 units, and refuses control characters such as line breaks.
export const nameProblem = (name: string) => {
  const characters = [...name];
  const isControl = (character: string) => {
    const code = character.codePointAt(0) ?? 0;
    return code < 0x20 || (code >= 0x7f && code <= 0x9f);
  };

  return characters.length > MAX_NAME_LENGTH || characters.some(isControl)
    ? `A beer's name must be at most ${MAX_NAME_LENGTH} characters, on one line.`
    : null;
};

// A name cut at a word to fit, or at 40 characters if it's one long word.
export const fitName = (name: string) => {
  const characters = [...name];

  if (characters.length <= MAX_NAME_LENGTH) {
    return name;
  }

  const start = characters.slice(0, MAX_NAME_LENGTH + 1).join('');
  const space = start.lastIndexOf(' ');

  return space > 0 ? start.slice(0, space) : characters.slice(0, MAX_NAME_LENGTH).join('');
};

// The names cameras, phones, screenshots and pastes give pictures, which say
// nothing about the beer: IMG_1234, PXL_20261203…, Screenshot 2026-12-03…,
// image.png.
const CAMERA_NAME =
  /^(img|pxl|dsc|dscn|mvimg|fb_img|screenshot|screen shot|photo|image|unnamed|untitled|download)(?=$|[\s_\-.(\d])/i;

// A picture's file name as a beer's name, for the Name field: "berlin-lager.png"
// gives "Berlin Lager", with the extension dropped, "-", "_" and "+" made
// spaces, each word starting with a capital, and a size such as "1024x1024"
// left out. A camera's name, one with no letters, or one that looks like an ID
// gives "".
export const nameFromFile = (fileName: string) => {
  const stem = fileName.replace(/\.[a-z0-9]{1,5}$/i, '');
  const looksLikeId = !/[\s_+-]/.test(stem) && stem.length >= 16 && /\d/.test(stem);

  if (CAMERA_NAME.test(stem) || !/\p{L}/u.test(stem) || looksLikeId) {
    return '';
  }

  const words = tidyName(stem.replace(/[-_+\p{Cc}]+/gu, ' '))
    .split(' ')
    .filter((word) => !/^\d+x\d+$/i.test(word))
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));

  return fitName(words.join(' '));
};

// An image address's file name as a beer's name, as nameFromFile. "" for a
// pasted data: address, or one that doesn't end in a name.
export const nameFromAddress = (address: string) => {
  let url: URL;

  try {
    url = new URL(address);
  } catch {
    return '';
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return '';
  }

  const last = url.pathname.split('/').filter(Boolean).pop() ?? '';

  try {
    return nameFromFile(decodeURIComponent(last));
  } catch {
    return nameFromFile(last);
  }
};

// The taps that have a beer, to rename it on each.
export const tapsWith = (libraries: TapLibrary[], id: string) =>
  libraries
    .filter((library) => library.beers.some((beer) => beer.id === id))
    .map((library) => library.tap);

export type RenameResult = {
  tap: TapLink;
  // Why it wasn't renamed there, or null if it was.
  error: string | null;
};

// Names a beer on one tap, or with "", takes its name away.
export const renameBeer = async (
  tap: TapLink,
  thisTapId: string,
  id: string,
  name: string
): Promise<RenameResult> => {
  try {
    const response = await fetch(tapAddress(tap, thisTapId, 'library/name'), {
      method: 'POST',
      body: new URLSearchParams({ id, name }),
      credentials: tapCredentials(thisPage()),
      signal: AbortSignal.timeout(tapTimeout(6000, thisPage())),
    });
    const result = await readDeviceJson(response);

    if (!response.ok || result.success !== true) {
      const message =
        typeof result.message === 'string' ? result.message : `status ${response.status}`;
      return { tap, error: message };
    }

    return { tap, error: null };
  } catch (error) {
    return { tap, error: failureOf(error) };
  }
};

// "Named it Berlin Lager.", then any tap that couldn't rename it, and any that
// couldn't be reached, where a copy keeps its old name.
export const renameSummary = (results: RenameResult[], unreachable: string[], name: string) => {
  const renamed = results.some((result) => !result.error);
  const parts = [
    !renamed ? 'Nothing was renamed.' : name ? `Named it ${name}.` : 'Took its name away.',
  ];

  for (const result of results) {
    if (result.error) {
      parts.push(`${result.tap.deviceName} couldn't rename it: ${sentenceCase(result.error)}`);
    }
  }

  if (unreachable.length > 0) {
    parts.push(
      `${namesText(unreachable)} couldn't be reached, so any copy there keeps its old name.`
    );
  }

  return parts.join(' ');
};

// The JPEG qualities tried, best first, until the picture fits. The voice
// service makes its library pictures with the same steps.
export const JPEG_QUALITIES = [0.9, 0.85, 0.8, 0.7, 0.6, 0.5, 0.4];

// The canvas as a JPEG of at most maxBytes, lowering the quality until it fits.
const jpegOf = async (canvas: HTMLCanvasElement, maxBytes: number): Promise<Blob> => {
  for (const quality of JPEG_QUALITIES) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality)
    );

    if (blob && blob.size <= maxBytes) {
      return blob;
    }
  }

  throw new Error('The picture is too detailed to save to the library.');
};

// A small copy of a picture for the grid.
export const thumbnailOf = async (picture: CanvasImageSource): Promise<Blob> => {
  const canvas = document.createElement('canvas');
  canvas.width = THUMBNAIL_SIZE;
  canvas.height = THUMBNAIL_SIZE;
  const context = canvas.getContext('2d');

  if (!context) {
    throw new Error('Unable to make the thumbnail.');
  }

  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, 0, 0, THUMBNAIL_SIZE, THUMBNAIL_SIZE);

  return jpegOf(canvas, MAX_THUMBNAIL_BYTES);
};

// The composed square, as it was before the six colours, as the library's
// picture and thumbnail.
export const beerPictures = async (
  pixels: Uint8ClampedArray,
  size: number
): Promise<{ picture: Blob; thumbnail: Blob }> => {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');

  if (!context) {
    throw new Error('Unable to make the picture.');
  }

  context.putImageData(new ImageData(new Uint8ClampedArray(pixels), size, size), 0, 0);

  return {
    picture: await jpegOf(canvas, MAX_PICTURE_BYTES),
    thumbnail: await thumbnailOf(canvas),
  };
};
