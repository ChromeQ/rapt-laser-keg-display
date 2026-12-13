// The taps the service can change, as the web app's tap switcher lists them:
// every tap with a profile in the config folder (config/tap-*.json), each with
// its address (loadDeviceConfig in app/scripts/device-config.ts). This is the only
// place a tap's address comes from; nothing in a request can change one.
import fs from 'node:fs';
import path from 'node:path';

import { loadDeviceConfig, type TapLink } from 'davbar-keg-display/device-config';

// deviceId is what requests name it by ("tap1"), deviceName what the service
// calls it ("Tap 1"), and url its address ("http://davbar-tap1.local/").
export type Tap = TapLink;

const TAP_PROFILE = /^tap-.+\.json$/;

// configDirectory holds the profiles, such as the repo's config/. Any one tap's
// profile lists them all.
export const loadTaps = (configDirectory: string): Tap[] => {
  const directory = path.resolve(configDirectory);
  const profile = fs
    .readdirSync(directory)
    .filter((name) => TAP_PROFILE.test(name))
    .sort()[0];

  if (!profile) {
    throw new Error(`There's no tap profile (tap-*.json) in ${directory}.`);
  }

  return loadDeviceConfig(path.join(directory, profile)).config.taps;
};

export const findTap = (taps: Tap[], id: string) => taps.find((tap) => tap.deviceId === id) ?? null;
