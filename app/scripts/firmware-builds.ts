import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { repositoryDirectory } from './device-config.ts';

// Each uploaded firmware build's ELF, kept to read the device log's "crash
// details": its addresses only mean something with the build that crashed.
// Named by the build's ID, as in the log's boot entry (the start of the ELF's
// SHA-256). Not committed: esp32/builds is in esp32/.gitignore.
export const buildsDirectory = path.join(repositoryDirectory, 'esp32', 'builds');

// The tap's PlatformIO environment, esp32/platformio.ini's default_envs.
export const builtElfPath = path.join(
  repositoryDirectory,
  'esp32',
  '.pio',
  'build',
  'seeed_xiao_esp32s3',
  'firmware.elf'
);

// About 22 MB each.
const keptBuilds = 30;

export const firmwareIdOf = (elfPath: string) =>
  createHash('sha256').update(fs.readFileSync(elfPath)).digest('hex').slice(0, 8);

export const buildPathFor = (firmwareId: string) => path.join(buildsDirectory, `${firmwareId}.elf`);

// Keeps the build just uploaded, and the newest others.
export const keepBuild = (elfPath = builtElfPath) => {
  fs.mkdirSync(buildsDirectory, { recursive: true });

  const firmwareId = firmwareIdOf(elfPath);
  fs.copyFileSync(elfPath, buildPathFor(firmwareId));

  const builds = fs
    .readdirSync(buildsDirectory)
    .filter((name) => name.endsWith('.elf'))
    .map((name) => {
      const buildPath = path.join(buildsDirectory, name);
      return { buildPath, modified: fs.statSync(buildPath).mtimeMs };
    })
    .sort((a, b) => b.modified - a.modified);

  for (const { buildPath } of builds.slice(keptBuilds)) {
    fs.rmSync(buildPath);
  }

  return firmwareId;
};
