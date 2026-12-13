// Sends a command to a real tap as a request from Home Assistant will, to check
// from a laptop on the taps' network: a keg state, a beer from KegLand or from
// the taps' libraries, with an ABV if one is given, or a new ABV for the beer on
// the tap's screen. It changes the tap's picture, and saves a beer to its
// library.
//
// Usage (from app/):
//   pnpm --dir voice-service dev:show --tap tap1 --keg empty
//   pnpm --dir voice-service dev:show --tap tap2 --keg ready --date yesterday
//   pnpm --dir voice-service dev:show --tap tap1 --beer "sour batch kids"
//   pnpm --dir voice-service dev:show --tap tap1 --library "berlin lager"
//   pnpm --dir voice-service dev:show --tap tap1 --library "berlin lager" --abv "5.2 percent"
//   pnpm --dir voice-service dev:show --tap tap1 --abv 5.2
//
// dev:library finds a beer in the libraries without sending it.
//
// The arguments are checked as POST /show's body is (request.ts). The taps and
// lines come from the repo's config/, or DAVBAR_CONFIG_DIR.
import path from 'node:path';
import { parseArgs } from 'node:util';

import { dateLine, KEG_STATES } from '@chromeq/davbar-web/keg-states';
import type { TextLine } from '@chromeq/davbar-web/text-lines';
import { repositoryDirectory } from 'davbar-keg-display/device-config';
import { loadKegLines } from 'davbar-keg-display/keg-lines';

import { registerFonts, webFontsDirectory } from '../src/canvas.ts';
import {
  changeAbv,
  showBeer,
  showKegState,
  showLibraryBeer,
  type CommandResult,
} from '../src/commands.ts';
import { readShowRequest } from '../src/request.ts';
import { loadTaps } from '../src/taps.ts';

const configDirectory = process.env.DAVBAR_CONFIG_DIR ?? path.join(repositoryDirectory, 'config');
const taps = loadTaps(configDirectory);

const usage = () =>
  [
    'Usage: pnpm --dir voice-service dev:show --tap <tap> --keg <state> [--date <day>]',
    '       pnpm --dir voice-service dev:show --tap <tap> --beer <name> [--abv <abv>]',
    '       pnpm --dir voice-service dev:show --tap <tap> --library <name> [--abv <abv>]',
    '       pnpm --dir voice-service dev:show --tap <tap> --abv <abv>',
    `  --tap   ${taps.map((tap) => tap.deviceId).join(', ')}`,
    `  --keg   ${KEG_STATES.join(', ')}`,
    '  --date  today (the default), yesterday',
    "  --beer     a beer's name, to search KegLand for",
    "  --library  a beer's name, to find in the taps' libraries",
    '  --abv      an ABV as said, such as 5.2, "5.2 percent" or "four and a half": alone, for',
    "             the beer on the tap's screen",
  ].join('\n');

const stop: (message: string) => never = (message) => {
  console.error(`${message}\n\n${usage()}`);
  process.exit(2);
};

const readArguments = () => {
  try {
    return parseArgs({
      options: {
        tap: { type: 'string', default: '' },
        keg: { type: 'string' },
        date: { type: 'string' },
        beer: { type: 'string' },
        library: { type: 'string' },
        abv: { type: 'string' },
      },
    }).values;
  } catch (error) {
    return stop(error instanceof Error ? error.message : String(error));
  }
};

const values = readArguments();

const given = [values.keg, values.beer, values.library].filter((value) => value !== undefined);

if (given.length > 1 || (given.length === 0 && values.abv === undefined)) {
  stop('Give one of --keg, --beer, --library or --abv.');
}

if (values.keg !== undefined && values.abv !== undefined) {
  stop('A keg state takes no --abv.');
}

// The request Home Assistant would send. A field it doesn't take is turned
// down, as from Home Assistant.
const body =
  values.keg !== undefined
    ? { tap: values.tap, action: 'keg-state', state: values.keg, date: values.date }
    : values.beer !== undefined
      ? {
          tap: values.tap,
          action: 'beer',
          source: 'kegland',
          query: values.beer,
          abv: values.abv,
          date: values.date,
        }
      : values.library !== undefined
        ? {
            tap: values.tap,
            action: 'library',
            query: values.library,
            abv: values.abv,
            date: values.date,
          }
        : { tap: values.tap, action: 'abv', abv: values.abv, date: values.date };
const read = readShowRequest(JSON.parse(JSON.stringify(body)), taps);

if (!read.ok) {
  stop(read.message);
}

const { command } = read;
const { tap } = command;

registerFonts(webFontsDirectory());
const lines = loadKegLines(path.join(configDirectory, 'keg-lines.json'));
let result: CommandResult;

// The beer's lines of text, as drawn.
const showLines = (textLines: TextLine[]) => {
  console.log(
    textLines.length === 0
      ? 'Lines: none.'
      : `Lines: ${textLines.map((line) => JSON.stringify(line.text)).join(', ')}.`
  );
};

if (command.action === 'keg-state') {
  console.log(`Asking ${tap.deviceName} at ${tap.url} for its status…`);
  const shown = await showKegState(command, { lines });

  if (shown.picture) {
    const { line, date, wholeScreen, bytes } = shown.picture;

    console.log(
      `Drew "${line}", ${dateLine(command.state, date)}, for the ${wholeScreen ? 'whole screen' : 'square'}: ${bytes.toLocaleString('en-AU')} bytes.`
    );
  }

  result = shown;
} else if (command.action === 'library') {
  console.log(`Asking every tap for its library, for ${tap.deviceName} at ${tap.url}…`);
  const shown = await showLibraryBeer(command, { lines });

  console.log(
    `Libraries from ${shown.libraries.map((library) => library.tap.deviceName).join(', ') || 'no tap'}.`
  );

  if (shown.beer) {
    console.log(
      `Found: ${shown.beer.name} (${shown.beer.id}), on ${shown.beer.taps.map((each) => each.deviceName).join(', ')}.`
    );
  }

  if (shown.picture) {
    console.log(
      `Composed it for the ${shown.picture.whole ? 'whole screen' : 'square'}: ${shown.picture.bytes.length.toLocaleString('en-AU')} bytes.`
    );
    showLines(shown.lines);
  }

  if (shown.saved && 'id' in shown.saved) {
    console.log(`Library: ${shown.saved.outcome}, ID ${shown.saved.id}.`);
  }

  result = shown;
} else if (command.action === 'abv') {
  console.log(`Asking ${tap.deviceName} at ${tap.url} for the beer on its screen…`);
  const shown = await changeAbv(command, { lines });

  if (shown.beer) {
    console.log(`On its screen: ${shown.beer.name ?? 'a beer with no name'} (${shown.beer.id}).`);
  }

  if (shown.picture) {
    console.log(
      `Composed it for the ${shown.picture.whole ? 'whole screen' : 'square'}: ${shown.picture.bytes.length.toLocaleString('en-AU')} bytes.`
    );
    showLines(shown.lines);
  }

  if (shown.saved && 'id' in shown.saved) {
    console.log(`Library: ${shown.saved.outcome}, ID ${shown.saved.id}.`);
  }

  result = shown;
} else {
  console.log(`Searching KegLand for "${command.query}", for ${tap.deviceName} at ${tap.url}…`);
  const shown = await showBeer(command, { lines });

  if (shown.product) {
    console.log(`Found: ${shown.product.title}`);
  }

  if (shown.picture) {
    console.log(
      `Composed it for the ${shown.picture.whole ? 'whole screen' : 'square'}: ${shown.picture.bytes.length.toLocaleString('en-AU')} bytes.`
    );
    showLines(shown.lines);
  }

  if (shown.saved && 'id' in shown.saved) {
    console.log(`Library: ${shown.saved.outcome}, ID ${shown.saved.id}.`);
  }

  result = shown;
}

console.log(result.answer.speech);

if (result.failure) {
  console.log(`Details: ${result.failure}`);
}

if (result.answer.ok) {
  console.log('The tap redraws its screen in about 22s.');
}

process.exitCode = result.answer.ok ? 0 : 1;
