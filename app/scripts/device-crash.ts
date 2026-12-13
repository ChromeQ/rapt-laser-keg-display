import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { crashEntriesIn } from './crash-log.ts';
import { buildPathFor } from './firmware-builds.ts';

// Reads the "crash details" entries in a downloaded device log: where each crash
// was in the code, from the build that crashed (kept by pnpm device:upload).

const usage = 'Usage: pnpm device:crash <downloaded log.csv>';

const logPath = process.argv[2];

if (!logPath) {
  throw new Error(usage);
}

const addr2line = path.join(
  process.env.HOME ?? '',
  '.platformio/packages/toolchain-xtensa-esp32s3/bin/xtensa-esp32s3-elf-addr2line'
);

const crashes = crashEntriesIn(
  fs.readFileSync(path.resolve(process.env.INIT_CWD ?? process.cwd(), logPath), 'utf8')
);

if (crashes.length === 0) {
  console.log('No crash details in this log.');
}

for (const { time, details, firmwareId, addresses } of crashes) {
  console.log(`\n${time} crash details: ${details}`);

  if (!firmwareId || addresses.length === 0) {
    console.log('  Nothing to read: no firmware ID or no backtrace.');
    continue;
  }

  const buildPath = buildPathFor(firmwareId);

  if (!fs.existsSync(buildPath)) {
    console.log(
      `  Firmware ${firmwareId} isn't in esp32/builds: it was uploaded from another ` +
        'computer, before builds were kept, or is older than the 30 kept.'
    );
    continue;
  }

  // -p one line each, -f function, -i the calls inlined into it, -a address,
  // -C readable C++ names.
  const result = spawnSync(addr2line, ['-pfiaC', '-e', buildPath, ...addresses], {
    encoding: 'utf8',
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0 || result.signal) {
    const reason = result.stderr.trim() || `exit ${result.status ?? result.signal}`;
    console.error(`  Couldn't read firmware ${firmwareId}'s build (${buildPath}): ${reason}`);
    process.exitCode = 1;
    continue;
  }

  console.log(
    result.stdout
      .trimEnd()
      .split('\n')
      .map((decoded) => `  ${decoded}`)
      .join('\n')
  );
}
