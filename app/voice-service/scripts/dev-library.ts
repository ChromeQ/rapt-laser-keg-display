// Lists the beers in every tap's library, with the names a library request
// finds them by, and with a name, what it would find, touching no screen: to
// check from a laptop on the taps' network how a name is heard and matched.
//
// Usage (from app/):
//   pnpm --dir voice-service dev:library
//   pnpm --dir voice-service dev:library berlin lager
//
// The taps come from the repo's config/, or DAVBAR_CONFIG_DIR.
import path from 'node:path';

import { formatLastShown, mergeLibraries } from '@chromeq/davbar-web/library';
import { repositoryDirectory } from 'davbar-keg-display/device-config';

import { findInLibrary, wordsOf } from '../src/library-search.ts';
import { tidyQuery } from '../src/request.ts';
import { getTapLibrary } from '../src/tap-client.ts';
import { loadTaps } from '../src/taps.ts';

const configDirectory = process.env.DAVBAR_CONFIG_DIR ?? path.join(repositoryDirectory, 'config');
const taps = loadTaps(configDirectory);
const query = tidyQuery(process.argv.slice(2).join(' '));

const answers = await Promise.allSettled(taps.map((tap) => getTapLibrary(tap)));
const libraries = answers.flatMap((answer, index) => {
  if (answer.status === 'rejected') {
    console.log(`${taps[index]?.deviceName}: ${(answer.reason as Error).message}`);
    return [];
  }

  const count = answer.value.beers.length;

  console.log(`${answer.value.tap.deviceName}: ${count} ${count === 1 ? 'beer' : 'beers'}.`);
  return [answer.value];
});
const beers = mergeLibraries(libraries);

console.log('');

for (const beer of beers) {
  const name = beer.name === null ? '(no name)' : `${beer.name}  [${wordsOf(beer.name).join(' ')}]`;

  console.log(`${beer.id}  ${name}  ${formatLastShown(beer)}`);
}

if (query) {
  const found = findInLibrary(query, beers);

  console.log(`\n"${query}" is heard as [${wordsOf(query).join(' ')}]:`);
  console.log(
    found.kind === 'found'
      ? `  finds ${found.beer.name} (${found.beer.id}), on ${found.beer.taps.map((tap) => tap.deviceName).join(', ')}.`
      : found.kind === 'several'
        ? `  fits several as well as each other: ${found.names.join('; ')}.`
        : '  finds nothing.'
  );
}

process.exitCode = libraries.length > 0 ? 0 : 1;
