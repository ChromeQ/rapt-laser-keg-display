// Where this page reaches the other taps. At home, a tap's page is opened by its
// .local name (or address), and the others are reached the same way. From
// outside the house, a tap's page comes through the home's proxy, at the home's
// name and that tap's port, so the others are reached at the same name and their
// own ports (remotePort in each tap's profile). The home's name isn't stored
// anywhere: it's whatever this page was opened at.
import type { TapLink } from './device-config';

export type Page = Pick<Location, 'protocol' | 'hostname'>;

const ipv4 = /^\d{1,3}(\.\d{1,3}){3}$/;

// Whether a page came through the home's proxy, rather than straight from a tap
// by its .local name or address, or from the dev server.
export const isRemotePage = (page: Page) => {
  const host = page.hostname;

  return !(
    host === '' ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    ipv4.test(host) ||
    host.startsWith('[')
  );
};

// A tap's page, as this page should reach it. A tap without a remotePort keeps
// its .local address.
export const tapUrl = (tap: TapLink, page: Page) =>
  isRemotePage(page) && tap.remotePort !== undefined
    ? `${page.protocol}//${page.hostname}:${tap.remotePort}/`
    : tap.url;

// This page, or for tests (which have none) a page at home.
export const thisPage = (): Page =>
  typeof location === 'undefined' ? { protocol: 'http:', hostname: 'localhost' } : location;

// Through the proxy, each tap's port asks for the login, and the browser only
// sends another port's login when a request asks for it. The tap allows that
// (esp32/lib/BeerLibrary, isRemoteTapOrigin).
export const tapCredentials = (page: Page): RequestCredentials =>
  isRemotePage(page) ? 'include' : 'same-origin';

// How long to wait for another tap, given how long to wait at home, where a tap
// that's off is given up on quickly. Through the proxy, the proxy answers for a
// tap that's off itself, and the browser may be showing its login box for that
// tap, which giving up would close, so it waits up to 2 minutes.
export const LOGIN_WAIT_MS = 2 * 60 * 1000;

export const tapTimeout = (atHomeMs: number, page: Page) =>
  isRemotePage(page) ? Math.max(atHomeMs, LOGIN_WAIT_MS) : atHomeMs;
