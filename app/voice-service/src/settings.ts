// The service's settings, from its environment. Only VOICE_SERVICE_TOKEN is
// needed; the rest have defaults for running from the repo. The container sets
// DAVBAR_CONFIG_DIR and DAVBAR_FONTS_DIR to its own copies, as the defaults find
// the repo's from where this code is, which changes once it's bundled.
import path from 'node:path';

import { repositoryDirectory } from 'davbar-keg-display/device-config';

import { webFontsDirectory } from './canvas.ts';

export type Settings = {
  // What Home Assistant sends as Authorization: Bearer <token>.
  token: string;
  // Where it listens: only on the machine itself, always. It isn't a setting,
  // so nothing in the environment (such as a HOST that a shell or CI sets to the
  // machine's name) can open the service to the network.
  host: '127.0.0.1';
  port: number;
  // The tap profiles (tap-*.json) and keg-lines.json.
  configDirectory: string;
  // The web app's fonts (canvas.ts, FONTS).
  fontsDirectory: string;
};

export const MIN_TOKEN_LENGTH = 32;

// A problem with the settings, to show instead of a stack trace. Its message
// never includes the token.
export class SettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SettingsError';
  }
}

const readPort = (value: string | undefined) => {
  if (value === undefined) {
    return 8787;
  }

  const port = Number(value);

  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new SettingsError('PORT must be a port number, from 1 to 65535.');
  }

  return port;
};

// Where the tap profiles, keg lines and fonts are: the container's copies, or
// when running from the repo, the repo's own.
export const readDirectories = (environment: NodeJS.ProcessEnv) => ({
  configDirectory: environment.DAVBAR_CONFIG_DIR || path.join(repositoryDirectory, 'config'),
  fontsDirectory: environment.DAVBAR_FONTS_DIR || webFontsDirectory(),
});

export const readSettings = (environment: NodeJS.ProcessEnv): Settings => {
  const token = environment.VOICE_SERVICE_TOKEN ?? '';

  if (token.length < MIN_TOKEN_LENGTH || /\s/.test(token)) {
    throw new SettingsError(
      `VOICE_SERVICE_TOKEN must be a token of at least ${MIN_TOKEN_LENGTH} characters, with no ` +
        'spaces, such as one from openssl rand -hex 32.'
    );
  }

  return {
    token,
    host: '127.0.0.1',
    port: readPort(environment.PORT),
    ...readDirectories(environment),
  };
};
