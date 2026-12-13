import path from 'node:path';

import { repositoryDirectory } from 'davbar-keg-display/device-config';
import { describe, expect, it } from 'vitest';

import { webFontsDirectory } from '../src/canvas.ts';
import { readSettings, SettingsError } from '../src/settings.ts';

const token = 'a'.repeat(32);

const errorOf = (environment: NodeJS.ProcessEnv) => {
  try {
    readSettings(environment);
  } catch (error) {
    expect(error).toBeInstanceOf(SettingsError);

    return (error as SettingsError).message;
  }

  throw new Error('The settings were taken.');
};

describe('the settings', () => {
  it('need only the token, listening on the machine itself by default', () => {
    expect(readSettings({ VOICE_SERVICE_TOKEN: token })).toEqual({
      token,
      host: '127.0.0.1',
      port: 8787,
      configDirectory: path.join(repositoryDirectory, 'config'),
      fontsDirectory: webFontsDirectory(),
    });
  });

  it('take the port and folders from the environment', () => {
    expect(
      readSettings({
        VOICE_SERVICE_TOKEN: token,
        PORT: '8080',
        DAVBAR_CONFIG_DIR: '/app/config',
        DAVBAR_FONTS_DIR: '/app/fonts',
      })
    ).toMatchObject({
      port: 8080,
      configDirectory: '/app/config',
      fontsDirectory: '/app/fonts',
    });
  });

  // Where it listens isn't a setting: any other address would let the rest of
  // the network reach it.
  it.each(['0.0.0.0', '::', '::1', 'raspberrypi'])(
    'listen on 127.0.0.1 only, whatever HOST is (%s)',
    (host) => {
      expect(readSettings({ VOICE_SERVICE_TOKEN: token, HOST: host }).host).toBe('127.0.0.1');
    }
  );

  it.each([
    { case: 'missing', value: undefined },
    { case: 'empty', value: '' },
    { case: '31 characters', value: 'b'.repeat(31) },
    { case: 'with a space', value: `${'c'.repeat(20)} ${'c'.repeat(20)}` },
  ])("won't start with a token that's $case, and never say what it was", ({ value }) => {
    const message = errorOf({ VOICE_SERVICE_TOKEN: value });

    expect(message).toMatch(/^VOICE_SERVICE_TOKEN must be a token of at least 32 characters/);

    if (value) {
      expect(message).not.toContain(value.slice(0, 20));
    }
  });

  it.each(['http', '0', '65536', '80.5', '-1', ''])("won't take %j as the port", (port) => {
    expect(errorOf({ VOICE_SERVICE_TOKEN: token, PORT: port })).toBe(
      'PORT must be a port number, from 1 to 65535.'
    );
  });
});
