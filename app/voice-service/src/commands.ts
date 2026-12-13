// The commands Home Assistant sends, each run for one tap, and the answer it
// reads back, with a sentence to say (docs/plans/2026-12-voice-service.md, API,
// docs/plans/2026-12-library-names.md, Voice service, and
// docs/plans/2026-12-text-lines.md, Voice service).
import { kegStateName, type KegLines, type KegState } from '@chromeq/davbar-web/keg-states';
import {
  beerIdOf,
  beerOnScreen,
  mergeLibraries,
  namesText,
  type LibraryBeer,
  type TapBeer,
  type TapLibrary,
} from '@chromeq/davbar-web/library';
import {
  abvOf,
  formatAbv,
  linesText,
  MAX_ABV,
  withAbv,
  type TextLine,
} from '@chromeq/davbar-web/text-lines';
import type { PictureSource } from '@chromeq/davbar-web/picture-source';
import type { Canvas } from '@napi-rs/canvas';

import { readAbv } from './abv.ts';
import {
  beerBytes,
  composeBeer,
  composeImage,
  decodeImage,
  libraryPictures,
  type BeerPicture,
} from './beer-picture.ts';
import { chooseKegLine, drawKegPicture, kegDate, type KegDay } from './keg-picture.ts';
import { fetchProductImage, kegLandName, searchKegLand, type Product } from './kegland.ts';
import { findInLibrary, type NamedBeer } from './library-search.ts';
import { FetchError, type Send } from './safe-fetch.ts';
import {
  getBeerFile,
  getBeerLines,
  getTapLibrary,
  getTapStatus,
  NoLibraryError,
  postTapImage,
  postTapLibrary,
  TapError,
  type LibrarySave,
  type TapStatus,
} from './tap-client.ts';
import type { Tap } from './taps.ts';

export type FailureCode =
  | 'tap_unreachable'
  | 'tap_busy'
  | 'tap_refused'
  | 'beer_not_found'
  | 'source_busy'
  | 'source_failed'
  | 'not_in_library'
  | 'several_in_library'
  | 'library_unreachable'
  | 'abv_not_understood'
  | 'no_beer_on_tap'
  | 'timed_out';

// What became of a beer sent to the library, as Home Assistant hears it, with
// the reason for full or failed.
export type LibraryOutcome = {
  outcome: 'saved' | 'already-saved' | 'full' | 'failed';
  message?: string;
};

export type Answer =
  | {
      ok: true;
      speech: string;
      tap: string;
      // Sent, not showing: the tap answers before it redraws, about 22s later.
      display: 'sent';
      // For a beer, KegLand's title or the library's name; null for a keg state,
      // or a beer with no name whose ABV was changed.
      product: { title: string } | null;
      library: LibraryOutcome | null;
    }
  | { ok: false; code: FailureCode; speech: string };

export type KegStateCommand = { action: 'keg-state'; tap: Tap; state: KegState; date: KegDay };

// A beer from KegLand, by name. abv is the ABV as said, or null for none. taps
// are every tap, whose libraries may have the beer's lines.
export type BeerCommand = {
  action: 'beer';
  tap: Tap;
  source: 'kegland';
  query: string;
  abv: string | null;
  taps: Tap[];
};

// A beer from the taps' libraries, by name, as BeerCommand. taps are every tap,
// whose libraries are searched.
export type LibraryCommand = {
  action: 'library';
  tap: Tap;
  query: string;
  abv: string | null;
  taps: Tap[];
};

// A new ABV for the beer on a tap's screen, as said.
export type AbvCommand = { action: 'abv'; tap: Tap; abv: string };

export type Command = KegStateCommand | BeerCommand | LibraryCommand | AbvCommand;

export type CommandContext = {
  lines: KegLines;
  // The request's deadline (docs/plans/2026-12-voice-service.md, Deadline).
  signal?: AbortSignal;
  // For the tests: the time, pickLine's random, and KegLand without the internet.
  now?: () => Date;
  random?: () => number;
  send?: Send;
};

export type CommandResult = {
  answer: Answer;
  // What went wrong, in more detail than the speech, for the log and dev:show.
  failure: string | null;
};

export type KegStateResult = CommandResult & {
  // What was drawn, if it got that far, for dev:show.
  picture: { line: string; date: Date; wholeScreen: boolean; bytes: number } | null;
};

export type BeerResult = CommandResult & {
  // What KegLand found, if it got that far, and what was composed and sent, with
  // its lines, for dev:show and the tests.
  product: Product | null;
  picture: BeerPicture | null;
  lines: TextLine[];
  saved: LibrarySave | null;
};

const failureCodes = {
  unreachable: 'tap_unreachable',
  refused: 'tap_refused',
  'timed-out': 'timed_out',
} as const;

const fullStop = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

// Whether the picture might have reached the tap decides what's said: before
// POST /image, nothing was sent; during it, the tap may have the picture but
// not have said so.
const failureSpeech = (tap: Tap, error: TapError) => {
  const name = tap.deviceName;

  if (error.step !== 'image') {
    return {
      unreachable: `${name} didn't answer, so nothing was sent.`,
      refused: `${name} answered with an error, so nothing was sent.`,
      'timed-out': `That took too long, so nothing was sent to ${name}.`,
    }[error.failure];
  }

  return {
    unreachable: `${name} didn't confirm the picture. It may still show it.`,
    refused: `${name} turned the picture down: ${fullStop(error.message)}`,
    'timed-out': `${name} didn't confirm the picture in time. It may still show it.`,
  }[error.failure];
};

// Keg empty or Keg ready (docs/plans/2026-12-voice-service.md, Keg state, step by
// step): asks the tap for its layout and line, draws, and sends the picture with
// its source.
export const showKegState = async (
  command: KegStateCommand,
  context: CommandContext
): Promise<KegStateResult> => {
  const { tap, state } = command;
  let picture: KegStateResult['picture'] = null;

  try {
    const status = await getTapStatus(tap, { signal: context.signal });
    const date = kegDate(command.date, context.now?.());
    const line = chooseKegLine(context.lines, state, status.source, context.random);
    const drawn = drawKegPicture(state, line, date, status.noLaser);

    picture = { line, date, wholeScreen: status.noLaser, bytes: drawn.bytes.length };

    if (context.signal?.aborted) {
      return {
        answer: {
          ok: false,
          code: 'timed_out',
          speech: `That took too long, so nothing was sent to ${tap.deviceName}.`,
        },
        picture,
        failure: 'The deadline passed while drawing.',
      };
    }

    await postTapImage(
      tap,
      drawn.bytes,
      { kind: 'keg', state, line, date: date.toISOString() },
      { signal: context.signal }
    );

    return {
      answer: {
        ok: true,
        speech: `Sent ${kegStateName[state]} to ${tap.deviceName}.`,
        tap: tap.deviceId,
        display: 'sent',
        product: null,
        library: null,
      },
      picture,
      failure: null,
    };
  } catch (error) {
    if (!(error instanceof TapError)) {
      throw error;
    }

    return {
      answer: { ok: false, code: failureCodes[error.failure], speech: failureSpeech(tap, error) },
      picture,
      failure: error.message,
    };
  }
};

export const runCommand = (command: Command, context: CommandContext): Promise<CommandResult> => {
  switch (command.action) {
    case 'keg-state':
      return showKegState(command, context);
    case 'beer':
      return showBeer(command, context);
    case 'library':
      return showLibraryBeer(command, context);
    case 'abv':
      return changeAbv(command, context);
  }
};

// Another request for the tap is still running (docs/plans/2026-12-voice-service.md,
// One request per tap at a time).
export const busyAnswer = (tap: Tap): Answer => ({
  ok: false,
  code: 'tap_busy',
  speech: `${tap.deviceName} is still busy with the last request, so nothing was sent.`,
});

// A reason as it's said after a colon: lower case to start, with a full stop.
const reasonText = (reason: string) => fullStop(reason.charAt(0).toLowerCase() + reason.slice(1));

// An ABV that couldn't be read, or is over MAX_ABV, said back as it was heard.
// The log gets only why, as it never repeats what was said.
const NOT_AN_ABV = `Not an ABV of 0 to ${MAX_ABV}%.`;
const unreadAbv = (tap: Tap, said: string) =>
  `I couldn't make an ABV of ${said.replace(/[\s.,!?;:]+$/u, '')}, ` +
  `so nothing was sent to ${tap.deviceName}.`;

// knownAs is the name the library knows the beer by, if it isn't the one said
// in sent, or "".
const librarySpeech = (sent: string, saved: LibrarySave, knownAs: string) => {
  const as = knownAs ? ` as ${knownAs}` : '';

  switch (saved.outcome) {
    case 'saved':
      return `${sent}, and saved it to its library${as}.`;
    case 'already-saved':
      return `${sent}. It was already in its library${as}.`;
    case 'full':
      return `${sent}, but its library is full, so it wasn't saved.`;
    case 'failed':
      return `${sent}, but it wasn't saved to its library: ${reasonText(saved.message)}`;
  }
};

const OUT_OF_TIME = 'it ran out of time';

type LibraryFiles = { picture: Buffer; thumbnail: Buffer };

// Saves a beer's picture and thumbnail to the tap's library, with its name and
// the lines it was sent with, as the web app does after a picture is sent. Lines
// too many to keep (linesText) are left out, so the tap's copy keeps its own.
// Never throws: whatever happens is the save's outcome, apart from the picture
// already sent.
const saveFiles = async (
  tap: Tap,
  files: LibraryFiles,
  name: string,
  lines: TextLine[],
  signal: AbortSignal | undefined
): Promise<LibrarySave> => {
  if (signal?.aborted) {
    return { outcome: 'failed', message: OUT_OF_TIME };
  }

  try {
    return await postTapLibrary(tap, files.picture, files.thumbnail, {
      name,
      lines: linesText(lines) ?? undefined,
      signal,
    });
  } catch (error) {
    if (!(error instanceof TapError)) {
      throw error;
    }

    return {
      outcome: 'failed',
      message: {
        'timed-out': OUT_OF_TIME,
        unreachable: "the tap didn't answer",
        refused: error.message,
      }[error.failure],
    };
  }
};

const libraryOutcome = (saved: LibrarySave): LibraryOutcome =>
  saved.outcome === 'full' || saved.outcome === 'failed'
    ? { outcome: saved.outcome, message: saved.message }
    : { outcome: saved.outcome };

// The answer for a beer sent, with its ABV if it has an ABV line, and what
// became of its library copy: with the name the library knows it by, if that
// isn't its title, so it can be asked for by name.
const sentBeer = (
  tap: Tap,
  title: string,
  lines: TextLine[],
  saved: LibrarySave,
  knownAs = title
): Answer => {
  const abv = abvOf(lines);

  return {
    ok: true,
    speech: librarySpeech(
      `Sent ${title}${abv ? `, ${abv} ABV,` : ''} to ${tap.deviceName}`,
      saved,
      knownAs === title ? '' : knownAs
    ),
    tap: tap.deviceId,
    display: 'sent',
    product: { title },
    library: libraryOutcome(saved),
  };
};

// A beer's lines, from the copy shown last (mergeLibraries), or none if that
// copy has none. Throws a TapError if they can't be fetched, as a beer is never
// sent without its lines.
const linesOf = (beer: Pick<LibraryBeer, 'id' | 'linesFrom'>, signal: AbortSignal | undefined) =>
  beer.linesFrom
    ? getBeerLines(beer.linesFrom, beer.id, { signal })
    : Promise.resolve<TextLine[]>([]);

// Every tap's library, asked at once. A tap that doesn't answer is left out,
// and so is one with no library. ownFailure is why the asked-for tap's library
// didn't answer, if it didn't: a beer is then never sent to it, as saving it
// would replace the lines that tap keeps with the beer, unknown, with others or
// none. A tap with no library keeps no lines, so that's no failure.
const askLibraries = async (tap: Tap, taps: Tap[], signal: AbortSignal | undefined) => {
  const asked = taps.some((each) => each.deviceId === tap.deviceId) ? taps : [...taps, tap];
  const answers = await Promise.allSettled(asked.map((each) => getTapLibrary(each, { signal })));
  const own = answers[asked.findIndex((each) => each.deviceId === tap.deviceId)];
  let ownFailure: TapError | null = null;

  if (own?.status === 'rejected' && !(own.reason instanceof NoLibraryError)) {
    if (!(own.reason instanceof TapError)) {
      throw own.reason;
    }

    ownFailure = own.reason;
  }

  return {
    libraries: answers.flatMap((answer) => (answer.status === 'fulfilled' ? [answer.value] : [])),
    reasons: answers.flatMap((answer) =>
      answer.status === 'rejected' ? [String((answer.reason as Error).message)] : []
    ),
    ownFailure,
  };
};

// The lines with the ABV said, if one was, placed for the tap's layout.
const linesWithAbv = (lines: TextLine[], abv: number | null, status: TapStatus) =>
  abv === null ? lines : withAbv(lines, abv, status.noLaser);

// Why the picture on a tap isn't a beer its library has (beerOnScreen), for the
// log.
const notABeer = (source: PictureSource | null) => {
  switch (source?.kind) {
    case undefined:
      return "Its picture doesn't say which beer it is.";
    case 'keg':
      return 'Its picture is a keg state.';
    case 'text':
      return 'Its picture is text.';
    case 'beer':
      return `Its beer, ${source.id}, isn't in its library.`;
  }
};

// A beer from KegLand by name (docs/plans/2026-12-voice-service.md, Beer, step
// by step): finds it, fetches and decodes its picture, asks the tap for its
// layout and composes the picture. If the beer is already in a library (its
// library JPEG's ID), it comes with its lines, as a library beer does
// (docs/plans/2026-12-text-lines.md, Voice service); nothing is sent if the
// tap's own library doesn't answer (askLibraries). Sets the ABV said, if one
// was, sends the picture with its lines, then saves it to the tap's library
// under the beer's own name, trimmed from KegLand's title (kegLandName), with
// its lines. The picture goes with the beer's ID as its source, as from the web
// app, so the tap's screen says which beer it is (beerOnScreen). The answer says
// the name the library knows it by, if that isn't KegLand's title.
export const showBeer = async (
  command: BeerCommand,
  context: CommandContext
): Promise<BeerResult> => {
  const { tap, query, taps } = command;
  const { signal, send } = context;
  const name = tap.deviceName;
  let product: Product | null = null;
  let picture: BeerPicture | null = null;
  let lines: TextLine[] = [];
  // The name of the tap's own copy of the beer, if it has one.
  let ownName: string | null = null;

  const nothingSent = (code: FailureCode, speech: string, failure: string): BeerResult => ({
    answer: { ok: false, code, speech },
    product,
    picture,
    lines,
    saved: null,
    failure,
  });
  const tooLong = (when: string) =>
    nothingSent(
      'timed_out',
      `That took too long, so nothing was sent to ${name}.`,
      `The deadline passed ${when}.`
    );

  const abv = command.abv === null ? null : readAbv(command.abv);

  if (command.abv !== null && abv === null) {
    return nothingSent('abv_not_understood', unreadAbv(tap, command.abv), NOT_AN_ABV);
  }

  // KegLand's failure: busy, the deadline, or anything else, which is said as
  // otherwise.
  const kegLandFailure = (error: unknown, otherwise: string) => {
    if (!(error instanceof FetchError)) {
      throw error;
    }

    if (error.failure === 'busy') {
      return nothingSent(
        'source_busy',
        `KegLand is busy just now, so nothing was sent to ${name}. Try again in a minute.`,
        error.message
      );
    }

    if (error.failure === 'timed-out') {
      return nothingSent(
        'timed_out',
        `That took too long, so nothing was sent to ${name}.`,
        error.message
      );
    }

    return nothingSent('source_failed', otherwise, error.message);
  };

  try {
    product = await searchKegLand(query, { signal, send });
  } catch (error) {
    return kegLandFailure(error, `KegLand's search didn't work, so nothing was sent to ${name}.`);
  }

  if (!product) {
    return nothingSent(
      'beer_not_found',
      `KegLand found no beer called "${query}", so nothing was sent to ${name}.`,
      'No product with a picture.'
    );
  }

  const { title } = product;
  let image: Canvas;

  try {
    const fetched = await fetchProductImage(product, { signal, send });

    try {
      image = await decodeImage(fetched.bytes);
    } catch (error) {
      return nothingSent(
        'source_failed',
        `KegLand's picture of ${title} couldn't be read, so nothing was sent to ${name}.`,
        `sharp: ${(error as Error).message}`
      );
    }
  } catch (error) {
    return kegLandFailure(
      error,
      `KegLand's picture of ${title} didn't come through, so nothing was sent to ${name}.`
    );
  }

  let files: LibraryFiles | null = null;
  // Why the library's JPEG couldn't be made, if it couldn't: never, in practice.
  let filesProblem = '';

  try {
    const status = await getTapStatus(tap, { signal });
    const composed = composeImage(image, status.noLaser);

    try {
      files = await libraryPictures(composed.square);
    } catch (error) {
      filesProblem = (error as Error).message;
    }

    // Its ID once saved, if it can be.
    const id = files && beerIdOf(files.picture);

    if (files) {
      if (signal?.aborted) {
        return tooLong('while composing');
      }

      const { libraries, ownFailure } = await askLibraries(tap, taps, signal);

      if (ownFailure) {
        throw ownFailure;
      }

      const known = mergeLibraries(libraries).find((beer) => beer.id === id);

      if (known) {
        lines = await linesOf(known, signal);
      }

      ownName =
        libraries
          .find((library) => library.tap.deviceId === tap.deviceId)
          ?.beers.find((beer) => beer.id === id)?.name ?? null;
    }

    lines = linesWithAbv(lines, abv, status);
    picture = { ...composed, bytes: beerBytes(composed, lines) };

    if (signal?.aborted) {
      return tooLong('while composing');
    }

    await postTapImage(tap, picture.bytes, id === null ? null : { kind: 'beer', id }, { signal });
  } catch (error) {
    if (!(error instanceof TapError)) {
      throw error;
    }

    if (error.step === 'lines' && error.failure !== 'timed-out') {
      return nothingSent(
        'library_unreachable',
        `The lines of text kept with ${title} couldn't be fetched, so nothing was sent to ${name}.`,
        error.message
      );
    }

    return nothingSent(failureCodes[error.failure], failureSpeech(tap, error), error.message);
  }

  const libraryName = kegLandName(title);
  const saved: LibrarySave = files
    ? await saveFiles(tap, files, libraryName, lines, signal)
    : { outcome: 'failed', message: filesProblem };
  // The name the library knows it by now: a beer already there keeps its own
  // name, and takes this one only if it had none (LibraryManager).
  const knownAs = (saved.outcome === 'already-saved' && ownName) || libraryName;

  return {
    answer: sentBeer(tap, title, lines, saved, knownAs),
    product,
    picture,
    lines,
    saved,
    failure: saved.outcome === 'failed' ? `Library: ${saved.message}` : null,
  };
};

export type LibraryResult = CommandResult & {
  // Every library that answered, the beer found, and what was composed and
  // sent, with its lines, as far as it got, for dev:show and the tests.
  libraries: TapLibrary[];
  beer: NamedBeer | null;
  picture: BeerPicture | null;
  lines: TextLine[];
  saved: LibrarySave | null;
};

// The most names said when several fit.
const MAX_NAMES_SAID = 4;

// "Berlin Lager and Moon Dog Lager", or the first few "and 3 more".
const someNames = (names: string[]) =>
  names.length <= MAX_NAMES_SAID
    ? namesText(names)
    : `${names.slice(0, MAX_NAMES_SAID - 1).join(', ')} and ${names.length - MAX_NAMES_SAID + 1} more`;

// A beer from the taps' libraries by name (docs/plans/2026-12-library-names.md,
// Voice service): asks every tap for its library at once, sending nothing if
// the asked-for tap's doesn't answer (askLibraries), finds the beer by
// name (findInLibrary), fetches its picture and thumbnail from a tap that has
// it, the asked-for tap first, and its lines from the copy shown last
// (docs/plans/2026-12-text-lines.md, Voice service). Sets the ABV said, if one
// was, composes and sends the picture with its lines as a KegLand beer's, then
// saves the library's own JPEG and thumbnail, with the name and lines, to the
// asked-for tap, so it keeps its ID and is never a second copy. The picture goes
// with that ID, as a KegLand beer's does.
export const showLibraryBeer = async (
  command: LibraryCommand,
  context: CommandContext
): Promise<LibraryResult> => {
  const { tap, query, taps } = command;
  const { signal } = context;
  const name = tap.deviceName;
  let libraries: TapLibrary[] = [];
  let beer: NamedBeer | null = null;
  let picture: BeerPicture | null = null;
  let lines: TextLine[] = [];

  const nothingSent = (code: FailureCode, speech: string, failure: string): LibraryResult => ({
    answer: { ok: false, code, speech },
    libraries,
    beer,
    picture,
    lines,
    saved: null,
    failure,
  });
  const tooLong = (when: string) =>
    nothingSent(
      'timed_out',
      `That took too long, so nothing was sent to ${name}.`,
      `The deadline passed ${when}.`
    );

  const abv = command.abv === null ? null : readAbv(command.abv);

  if (command.abv !== null && abv === null) {
    return nothingSent('abv_not_understood', unreadAbv(tap, command.abv), NOT_AN_ABV);
  }

  if (signal?.aborted) {
    return tooLong('before the libraries were asked');
  }

  const asked = await askLibraries(tap, taps, signal);

  libraries = asked.libraries;

  if (signal?.aborted) {
    return tooLong('while asking for the libraries');
  }

  if (libraries.length === 0) {
    return nothingSent(
      'library_unreachable',
      "I couldn't reach any tap's library.",
      asked.reasons.join(' ')
    );
  }

  if (asked.ownFailure) {
    return nothingSent(
      failureCodes[asked.ownFailure.failure],
      failureSpeech(tap, asked.ownFailure),
      asked.ownFailure.message
    );
  }

  const found = findInLibrary(query, mergeLibraries(libraries));

  if (found.kind === 'none') {
    return nothingSent(
      'not_in_library',
      `I couldn't find ${query} in the library.`,
      "No beer's name fits."
    );
  }

  if (found.kind === 'several') {
    return nothingSent(
      'several_in_library',
      `More than one beer fits ${query}: ${someNames(found.names)}. Say more of its name.`,
      `${found.names.length} names fit as well as each other.`
    );
  }

  beer = found.beer;

  const { id } = beer;
  const title = beer.name;
  const holders = [
    ...beer.taps.filter((each) => each.deviceId === tap.deviceId),
    ...beer.taps.filter((each) => each.deviceId !== tap.deviceId),
  ];
  const problems: string[] = [];
  let files: LibraryFiles | null = null;

  for (const holder of holders) {
    try {
      files = {
        picture: await getBeerFile(holder, id, 'picture', { signal }),
        thumbnail: await getBeerFile(holder, id, 'thumbnail', { signal }),
      };
      break;
    } catch (error) {
      if (!(error instanceof TapError)) {
        throw error;
      }

      problems.push(error.message);

      if (error.failure === 'timed-out') {
        break;
      }
    }
  }

  if (signal?.aborted) {
    return tooLong("while fetching the beer's picture");
  }

  if (!files) {
    return nothingSent(
      'library_unreachable',
      `${title}'s picture couldn't be fetched from any tap, so nothing was sent to ${name}.`,
      problems.join(' ')
    );
  }

  try {
    lines = await linesOf(beer, signal);
  } catch (error) {
    if (!(error instanceof TapError)) {
      throw error;
    }

    return error.failure === 'timed-out'
      ? tooLong("while fetching the beer's lines")
      : nothingSent(
          'library_unreachable',
          `${title}'s lines of text couldn't be fetched, so nothing was sent to ${name}.`,
          error.message
        );
  }

  let image: Canvas;

  try {
    image = await decodeImage(files.picture);
  } catch (error) {
    return nothingSent(
      'source_failed',
      `The library's picture of ${title} couldn't be read, so nothing was sent to ${name}.`,
      `sharp: ${(error as Error).message}`
    );
  }

  try {
    const status = await getTapStatus(tap, { signal });

    lines = linesWithAbv(lines, abv, status);
    picture = composeBeer(image, status.noLaser, lines);

    if (signal?.aborted) {
      return tooLong('while composing');
    }

    await postTapImage(tap, picture.bytes, { kind: 'beer', id: beer.id }, { signal });
  } catch (error) {
    if (!(error instanceof TapError)) {
      throw error;
    }

    return nothingSent(failureCodes[error.failure], failureSpeech(tap, error), error.message);
  }

  const saved = await saveFiles(tap, files, title, lines, signal);

  return {
    answer: sentBeer(tap, title, lines, saved),
    libraries,
    beer,
    picture,
    lines,
    saved,
    failure: saved.outcome === 'failed' ? `Library: ${saved.message}` : null,
  };
};

// What's said once the ABV is changed: the save only keeps it for next time.
const abvSpeech = (changed: string, saved: LibrarySave) => {
  switch (saved.outcome) {
    case 'saved':
    case 'already-saved':
      return `${changed}.`;
    case 'full':
      return `${changed}, but its library is full, so the new ABV wasn't kept.`;
    case 'failed':
      return `${changed}, but the new ABV wasn't kept in its library: ${reasonText(saved.message)}`;
  }
};

export type AbvResult = CommandResult & {
  // The beer on the tap's screen, if one was found, and what was composed and
  // sent, with its lines, as far as it got, for dev:show and the tests.
  beer: TapBeer | null;
  picture: BeerPicture | null;
  lines: TextLine[];
  saved: LibrarySave | null;
};

// A new ABV for the beer on a tap's screen (docs/plans/2026-12-text-lines.md,
// Voice service): asks the tap for its status and library, finds the beer on
// its screen as the web app's "Edit the picture on the tap" does (beerOnScreen),
// fetches its picture, thumbnail and lines from that tap, sets the ABV, composes
// and sends the picture for the tap's layout, then saves the lines with the
// beer, marking it shown again.
export const changeAbv = async (
  command: AbvCommand,
  context: CommandContext
): Promise<AbvResult> => {
  const { tap } = command;
  const { signal } = context;
  const name = tap.deviceName;
  let beer: TapBeer | null = null;
  let picture: BeerPicture | null = null;
  let lines: TextLine[] = [];

  const nothingSent = (code: FailureCode, speech: string, failure: string): AbvResult => ({
    answer: { ok: false, code, speech },
    beer,
    picture,
    lines,
    saved: null,
    failure,
  });

  const abv = readAbv(command.abv);

  if (abv === null) {
    return nothingSent('abv_not_understood', unreadAbv(tap, command.abv), NOT_AN_ABV);
  }

  let files: LibraryFiles;
  let status: TapStatus;

  try {
    status = await getTapStatus(tap, { signal });
    const library = await getTapLibrary(tap, { signal });

    beer = beerOnScreen(library.beers, status.source);

    if (!beer) {
      return nothingSent(
        'no_beer_on_tap',
        `${name} isn't showing a beer from its library, so its ABV wasn't changed.`,
        notABeer(status.source)
      );
    }

    files = {
      picture: await getBeerFile(tap, beer.id, 'picture', { signal }),
      thumbnail: await getBeerFile(tap, beer.id, 'thumbnail', { signal }),
    };
    lines = beer.lines ? await getBeerLines(tap, beer.id, { signal }) : [];
  } catch (error) {
    if (!(error instanceof TapError)) {
      throw error;
    }

    return nothingSent(failureCodes[error.failure], failureSpeech(tap, error), error.message);
  }

  const title = beer.name ?? 'The beer';
  let image: Canvas;

  try {
    image = await decodeImage(files.picture);
  } catch (error) {
    return nothingSent(
      'source_failed',
      `The library's picture of ${beer.name ?? 'the beer'} couldn't be read, so nothing was sent to ${name}.`,
      `sharp: ${(error as Error).message}`
    );
  }

  lines = withAbv(lines, abv, status.noLaser);
  picture = composeBeer(image, status.noLaser, lines);

  if (signal?.aborted) {
    return nothingSent(
      'timed_out',
      `That took too long, so nothing was sent to ${name}.`,
      'The deadline passed while composing.'
    );
  }

  try {
    await postTapImage(tap, picture.bytes, { kind: 'beer', id: beer.id }, { signal });
  } catch (error) {
    if (!(error instanceof TapError)) {
      throw error;
    }

    return nothingSent(failureCodes[error.failure], failureSpeech(tap, error), error.message);
  }

  const saved = await saveFiles(tap, files, beer.name ?? '', lines, signal);

  return {
    answer: {
      ok: true,
      speech: abvSpeech(`${title} on ${name} is now ${formatAbv(abv)} ABV`, saved),
      tap: tap.deviceId,
      display: 'sent',
      product: beer.name === null ? null : { title: beer.name },
      library: libraryOutcome(saved),
    },
    beer,
    picture,
    lines,
    saved,
    failure: saved.outcome === 'failed' ? `Library: ${saved.message}` : null,
  };
};
