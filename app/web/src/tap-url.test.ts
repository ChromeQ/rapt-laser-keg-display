import { describe, expect, it } from 'vitest';

import { isRemotePage, LOGIN_WAIT_MS, tapCredentials, tapTimeout, tapUrl } from './tap-url';

const tap2 = {
  deviceName: 'Tap 2',
  deviceId: 'tap2',
  url: 'http://davbar-tap2.local/',
  remotePort: 2725,
};
const atHome = { protocol: 'http:', hostname: 'davbar-tap1.local' };
const throughTheProxy = { protocol: 'https:', hostname: 'home.example.org' };

describe('reaching the other taps', () => {
  it('uses their .local names at home', () => {
    expect(tapUrl(tap2, atHome)).toBe('http://davbar-tap2.local/');
    expect(tapCredentials(atHome)).toBe('same-origin');
  });

  it("uses this page's name and their ports through the proxy, with the login", () => {
    expect(tapUrl(tap2, throughTheProxy)).toBe('https://home.example.org:2725/');
    expect(tapCredentials(throughTheProxy)).toBe('include');
  });

  it('keeps the .local name for a tap without a remote port', () => {
    expect(tapUrl({ ...tap2, remotePort: undefined }, throughTheProxy)).toBe(
      'http://davbar-tap2.local/'
    );
  });

  it('gives up on a tap quickly at home, but not while the browser asks for its login', () => {
    expect(tapTimeout(6000, atHome)).toBe(6000);
    expect(tapTimeout(6000, throughTheProxy)).toBe(LOGIN_WAIT_MS);
    expect(LOGIN_WAIT_MS).toBe(120000);
  });

  it('counts a page opened by a .local name, an address or the dev server as at home', () => {
    for (const hostname of ['davbar-tap1.local', '192.168.0.109', 'localhost', '[::1]', '']) {
      expect(isRemotePage({ protocol: 'http:', hostname })).toBe(false);
    }

    expect(isRemotePage(throughTheProxy)).toBe(true);
  });
});
