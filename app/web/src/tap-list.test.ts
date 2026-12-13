import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { loadDeviceConfig, repositoryDirectory } from '../../scripts/device-config.ts';

const tapsFor = (profile: string) =>
  loadDeviceConfig(path.join(repositoryDirectory, profile)).config.taps;

// Reads the real profiles in config/.
describe('the tap switcher list', () => {
  it("lists every DavBar tap in order, with each one's address", () => {
    expect(tapsFor('config/tap-2.json')).toEqual([
      {
        deviceName: 'Tap 1',
        deviceId: 'tap1',
        url: 'http://davbar-tap1.local/',
        remotePort: 2724,
      },
      {
        deviceName: 'Tap 2',
        deviceId: 'tap2',
        url: 'http://davbar-tap2.local/',
        remotePort: 2725,
      },
      {
        deviceName: 'Tap 3',
        deviceId: 'tap3',
        url: 'http://davbar-tap3.local/',
        remotePort: 2726,
      },
    ]);
  });

  it("leaves out profiles of another brand, such as the example's", () => {
    expect(tapsFor('config/example.json').map((tap) => tap.deviceName)).toEqual(['Tap 1']);
  });
});

// Profiles in a folder of their own
describe("a tap's remote port", () => {
  const folders: string[] = [];

  afterEach(() => {
    for (const folder of folders.splice(0)) {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });

  const profiles = (...remotePorts: unknown[]) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tap-profiles-'));
    folders.push(folder);

    remotePorts.forEach((remotePort, at) => {
      const profile = {
        brandName: 'DavBar',
        deviceName: `Tap ${at + 1}`,
        deviceId: `tap${at + 1}`,
        hostname: 'davbar',
        ...(remotePort === undefined ? {} : { remotePort }),
      };
      fs.writeFileSync(path.join(folder, `tap-${at + 1}.json`), JSON.stringify(profile));
    });

    return path.join(folder, 'tap-1.json');
  };

  it('is optional', () => {
    expect(loadDeviceConfig(profiles(2724, undefined)).config.taps).toEqual([
      { deviceName: 'Tap 1', deviceId: 'tap1', url: 'http://davbar-tap1.local/', remotePort: 2724 },
      { deviceName: 'Tap 2', deviceId: 'tap2', url: 'http://davbar-tap2.local/' },
    ]);
  });

  it("must be a port, in its own profile or another tap's", () => {
    expect(() => loadDeviceConfig(profiles('2724'))).toThrow(/remotePort/);
    expect(() => loadDeviceConfig(profiles(0))).toThrow(/remotePort/);
    expect(() => loadDeviceConfig(profiles(65536))).toThrow(/remotePort/);
    expect(() => loadDeviceConfig(profiles(2724.5))).toThrow(/remotePort/);
    // Left out means no port, but null isn't one (the firmware's build agrees)
    expect(() => loadDeviceConfig(profiles(null))).toThrow(/remotePort/);
    expect(() => loadDeviceConfig(profiles(2724, true))).toThrow(/remotePort/);
  });

  it("can't be another tap's", () => {
    expect(() => loadDeviceConfig(profiles(2724, 2724))).toThrow(/same "remotePort"/);
  });
});
