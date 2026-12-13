// Starts the voice service: reads its settings (settings.ts), registers the
// fonts, loads the taps and keg lines, and listens.
//
// Usage (from app/), with VOICE_SERVICE_TOKEN set:
//   pnpm --dir voice-service dev
import path from 'node:path';

import { loadKegLines } from 'davbar-keg-display/keg-lines';

import { registerFonts } from './canvas.ts';
import { runCommand } from './commands.ts';
import { createVoiceServer } from './server.ts';
import { readSettings, SettingsError } from './settings.ts';
import { loadTaps } from './taps.ts';

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

const readSettingsOrStop = () => {
  try {
    return readSettings(process.env);
  } catch (error) {
    if (error instanceof SettingsError) {
      console.error(error.message);
      process.exit(1);
    }

    throw error;
  }
};

const settings = readSettingsOrStop();

registerFonts(settings.fontsDirectory);
const taps = loadTaps(settings.configDirectory);
const lines = loadKegLines(path.join(settings.configDirectory, 'keg-lines.json'));

const server = createVoiceServer({
  token: settings.token,
  taps,
  run: (command, deadline) => runCommand(command, { lines, signal: deadline }),
  log,
});

server.listen(settings.port, settings.host, () => {
  log(
    `Listening on http://${settings.host}:${settings.port}, for ${taps.map((tap) => tap.deviceId).join(', ')}.`
  );
});

// docker stop sends SIGTERM: requests still running finish (each by its
// deadline), and nothing new is taken.
const stop = (signal: string) => {
  log(`${signal}: stopping once the requests still running have finished.`);
  server.close(() => process.exit(0));
  server.closeIdleConnections();
};

process.once('SIGTERM', () => stop('SIGTERM'));
process.once('SIGINT', () => stop('SIGINT'));
