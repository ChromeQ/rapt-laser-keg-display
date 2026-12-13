import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { repositoryDirectory } from 'davbar-keg-display/device-config';
import { describe, expect, it } from 'vitest';

import { findTap, loadTaps } from '../src/taps.ts';

// Reads the real profiles in config/.
const taps = loadTaps(path.join(repositoryDirectory, 'config'));

describe('the taps', () => {
  // The service only uses the .local address; remotePort is for pages away from home.
  it("lists every tap with a profile, with each one's address", () => {
    expect(taps).toEqual([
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

  it('finds a tap by the ID a request gives, and only a configured one', () => {
    expect(findTap(taps, 'tap2')?.deviceName).toBe('Tap 2');
    expect(findTap(taps, 'tap9')).toBeNull();
    expect(findTap(taps, '')).toBeNull();
    expect(findTap(taps, 'Tap 2')).toBeNull();
  });

  it('needs at least one tap profile', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-service-taps-'));

    try {
      expect(() => loadTaps(empty)).toThrow("There's no tap profile (tap-*.json) in");
    } finally {
      fs.rmSync(empty, { recursive: true });
    }
  });
});
