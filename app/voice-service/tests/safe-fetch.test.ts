import type dns from 'node:dns';
import type { IncomingHttpHeaders } from 'node:http';
import net from 'node:net';
import { Readable } from 'node:stream';

import { afterEach, describe, expect, it } from 'vitest';

import {
  checkAnswer,
  checkUrl,
  FetchError,
  httpsSend,
  isPublicAddress,
  MAX_REDIRECTS,
  RefusedAddressError,
  safeFetch,
  safeLookup,
  type FetchOptions,
  type Resolve,
  type Send,
} from '../src/safe-fetch.ts';

const SEARCH = new URL('https://kegland.com.au/search/suggest.json?q=sour+batch+kids');
const IMAGE = new URL('https://cdn.shopify.com/s/files/1/0667/3019/7248/files/beer.webp?v=1');

describe('the address rule', () => {
  // The first and last address of each refused block, and the addresses just
  // outside it, which are public.
  it.each([
    ['0.0.0.0', '0.255.255.255'],
    ['10.0.0.0', '10.255.255.255'],
    ['100.64.0.0', '100.127.255.255'],
    ['127.0.0.0', '127.255.255.255'],
    ['169.254.0.0', '169.254.255.255'],
    ['172.16.0.0', '172.31.255.255'],
    ['192.0.0.0', '192.0.0.255'],
    ['192.0.2.0', '192.0.2.255'],
    ['192.31.196.0', '192.31.196.255'],
    ['192.52.193.0', '192.52.193.255'],
    ['192.88.99.0', '192.88.99.255'],
    ['192.168.0.0', '192.168.255.255'],
    ['192.175.48.0', '192.175.48.255'],
    ['198.18.0.0', '198.19.255.255'],
    ['198.51.100.0', '198.51.100.255'],
    ['203.0.113.0', '203.0.113.255'],
    ['224.0.0.0', '255.255.255.255'],
  ])('refuses IPv4 %s to %s', (first, last) => {
    expect(isPublicAddress(first)).toBe(false);
    expect(isPublicAddress(last)).toBe(false);
  });

  it.each([
    '1.1.1.1',
    '9.255.255.255',
    '11.0.0.0',
    '100.63.255.255',
    '100.128.0.0',
    '126.255.255.255',
    '128.0.0.0',
    '172.15.255.255',
    '172.32.0.0',
    '192.167.255.255',
    '192.169.0.0',
    '198.17.255.255',
    '198.20.0.0',
    '223.255.255.255',
  ])('takes the public IPv4 address %s', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });

  it.each([
    // outside 2000::/3
    ['::', 'unspecified'],
    ['::1', 'loopback'],
    ['1fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', 'just below 2000::/3'],
    ['4000::', 'just above 2000::/3'],
    ['::7f00:1', 'IPv4-compatible'],
    ['64:ff9b::a00:1', 'NAT64'],
    ['64:ff9b:1::1', 'local-use NAT64'],
    ['100::1', 'discard-only'],
    ['fc00::', 'unique local'],
    ['fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', 'unique local'],
    ['fe80::1', 'link local'],
    ['ff02::1', 'multicast'],
    // special-purpose blocks within 2000::/3
    ['2001::', 'IETF protocol assignments'],
    ['2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff', 'IETF protocol assignments'],
    ['2001:0:4136:e378::1', 'Teredo'],
    ['2001:db8::', 'documentation'],
    ['2001:db8:ffff:ffff:ffff:ffff:ffff:ffff', 'documentation'],
    ['3fff::', 'documentation'],
    ['3fff:fff:ffff:ffff:ffff:ffff:ffff:ffff', 'documentation'],
    ['2002::', '6to4'],
    ['2002:c0a8:1::1', '6to4'],
    ['2002:ffff:ffff:ffff:ffff:ffff:ffff:ffff', '6to4'],
  ])('refuses IPv6 %s (%s)', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([
    '2606:4700:4700::1111',
    '2000::',
    '2001:200::',
    '2001:db7:ffff:ffff:ffff:ffff:ffff:ffff',
    '2001:db9::',
    '2003::',
    '3fff:1000::',
    '3fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
  ])('takes the global unicast IPv6 address %s', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });

  it('judges IPv4-mapped IPv6 by the IPv4 rule, in either form', () => {
    expect(isPublicAddress('::ffff:127.0.0.1')).toBe(false);
    expect(isPublicAddress('::ffff:7f00:1')).toBe(false);
    expect(isPublicAddress('::ffff:192.168.0.109')).toBe(false);
    expect(isPublicAddress('::ffff:1.1.1.1')).toBe(true);
    expect(isPublicAddress('::ffff:101:101')).toBe(true);
  });

  it.each(['fe80::1%eth0', '2606:4700:4700::1111%1', '', 'kegland.com.au', '1.1.1', '[::1]'])(
    'refuses %j, with a zone ID or not an address',
    (address) => {
      expect(isPublicAddress(address)).toBe(false);
    }
  );
});

const v4 = (address: string): dns.LookupAddress => ({ address, family: 4 });
const v6 = (address: string): dns.LookupAddress => ({ address, family: 6 });

describe("a lookup's answer", () => {
  it('needs at least one address, and every one public', () => {
    expect(checkAnswer([v4('1.1.1.1'), v6('2606:4700:4700::1111')])).toBeNull();
    expect(checkAnswer([])).toBe('it has no address');
    expect(checkAnswer([v4('1.1.1.1'), v4('127.0.0.1')])).toBe(
      "it has 127.0.0.1, which isn't a public address"
    );
  });
});

const resolvingTo =
  (addresses: dns.LookupAddress[]): Resolve =>
  (_hostname, callback) =>
    callback(null, addresses);

// What the lookup hands Node, asked as Node asks.
const lookUp = (resolve: Resolve, options: dns.LookupOptions) =>
  new Promise<{ error: Error | null; address: unknown; family: unknown }>((resolve2) =>
    safeLookup(resolve)('kegland.com.au', options, (error, address, family) =>
      resolve2({ error, address, family })
    )
  );

describe('the lookup Node calls while connecting', () => {
  const both = [v4('1.1.1.1'), v6('2606:4700:4700::1111')];

  it('gives the same answer whether Node asks for one address or all of them', async () => {
    expect(await lookUp(resolvingTo(both), { all: true })).toEqual({
      error: null,
      address: both,
      family: undefined,
    });
    expect(await lookUp(resolvingTo(both), {})).toEqual({
      error: null,
      address: '1.1.1.1',
      family: 4,
    });
    expect(await lookUp(resolvingTo(both), { family: 6 })).toEqual({
      error: null,
      address: '2606:4700:4700::1111',
      family: 6,
    });
  });

  it('refuses the whole answer for one refused address, however Node asks', async () => {
    const mixed = [v4('1.1.1.1'), v4('192.168.0.1')];

    for (const options of [{ all: true }, {}, { family: 4 }]) {
      const { error, address } = await lookUp(resolvingTo(mixed), options);

      expect(error).toBeInstanceOf(RefusedAddressError);
      expect(address).toBe('');
    }
  });

  it("passes on the system's own failure", async () => {
    const failure = Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
    const { error } = await lookUp((_hostname, callback) => callback(failure, []), {});

    expect(error).toBe(failure);
  });
});

// A server that only counts the connections it gets.
const servers: net.Server[] = [];

const countingServer = async () => {
  const server = net.createServer((socket) => socket.destroy());
  let connections = 0;

  server.on('connection', () => (connections += 1));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    port: (server.address() as net.AddressInfo).port,
    connections: () => connections,
    url: `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`,
  };
};

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve)))
  );
});

const failureOf = async (fetching: Promise<unknown>) => {
  const error = await fetching.then(
    () => null,
    (failure: unknown) => failure
  );

  expect(error).toBeInstanceOf(FetchError);

  return error as FetchError;
};

const searchOptions = (send: Send, options: Partial<FetchOptions> = {}): FetchOptions => ({
  accept: ['application/json'],
  maxBytes: 1024,
  limitMs: 1_000,
  send,
  ...options,
});

describe('connecting', () => {
  it('never connects to a name that resolves to a refused address', async () => {
    const server = await countingServer();
    const send = httpsSend(safeLookup(resolvingTo([v4('127.0.0.1')])), server.port);
    const error = await failureOf(safeFetch(SEARCH, searchOptions(send)));

    expect(error.failure).toBe('refused-address');
    expect(error.message).toBe(
      "kegland.com.au was refused: it has 127.0.0.1, which isn't a public address."
    );
    expect(server.connections()).toBe(0);
  });

  it('would have connected without the check, to the same name and address', async () => {
    const server = await countingServer();
    const unchecked: net.LookupFunction = (_hostname, options, callback) =>
      options.all ? callback(null, [v4('127.0.0.1')]) : callback(null, '127.0.0.1', 4);
    const send = httpsSend(unchecked, server.port);

    // The server hangs up, as it isn't TLS.
    await expect(
      send(SEARCH, { accept: 'application/json', signal: AbortSignal.timeout(1_000) })
    ).rejects.toThrow();
    expect(server.connections()).toBe(1);
  });

  it('ignores proxies set in the environment', async () => {
    const proxy = await countingServer();
    const names = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY'];
    const before = names.map((name) => process.env[name]);

    for (const name of names) {
      process.env[name] = proxy.url;
    }

    try {
      const send = httpsSend(safeLookup(resolvingTo([v4('127.0.0.1')])), 443);
      const error = await failureOf(safeFetch(SEARCH, searchOptions(send)));

      // Through a proxy, the name would have been the proxy's to look up.
      expect(error.failure).toBe('refused-address');
      expect(proxy.connections()).toBe(0);
    } finally {
      names.forEach((name, index) => {
        if (before[index] === undefined) {
          delete process.env[name];
        } else {
          process.env[name] = before[index];
        }
      });
    }
  });
});

type FakeAnswer = { status?: number; headers?: IncomingHttpHeaders; body?: string | Readable };

// Answers without the internet, keeping each URL asked for.
const fakeSend = (answer: (url: URL) => FakeAnswer) => {
  const asked: URL[] = [];
  const send: Send = async (url) => {
    asked.push(new URL(url));
    const { status = 200, headers = { 'content-type': 'application/json' }, body } = answer(url);

    return {
      status,
      headers,
      body: body instanceof Readable ? body : Readable.from([Buffer.from(body ?? '{}')]),
    };
  };

  return { send, asked };
};

const redirectTo = (location: string): FakeAnswer => ({ status: 302, headers: { location } });

describe('redirects', () => {
  it('follows one to an allowed URL, checking it first', async () => {
    const { send, asked } = fakeSend((url) =>
      url.searchParams.has('moved') ? {} : redirectTo('/search/suggest.json?moved=1')
    );
    const fetched = await safeFetch(SEARCH, searchOptions(send));

    expect(fetched.url.href).toBe('https://kegland.com.au/search/suggest.json?moved=1');
    expect(asked).toHaveLength(2);
  });

  it.each([
    ['another host', 'https://example.com/search/suggest.json'],
    ['http:', 'http://kegland.com.au/search/suggest.json'],
    ['an IP address', 'https://203.0.114.1/search/suggest.json'],
    ['another port', 'https://kegland.com.au:8443/search/suggest.json'],
    ['another path', '/cart.js'],
  ])('refuses one to %s, without asking it', async (_case, location) => {
    const { send, asked } = fakeSend(() => redirectTo(location));
    const error = await failureOf(safeFetch(SEARCH, searchOptions(send)));

    expect(error.failure).toBe('refused');
    expect(asked).toHaveLength(1);
  });

  it(`stops after ${MAX_REDIRECTS}`, async () => {
    const { send, asked } = fakeSend(() => redirectTo(SEARCH.href));
    const error = await failureOf(safeFetch(SEARCH, searchOptions(send)));

    expect(error.failure).toBe('refused');
    expect(error.message).toBe(`More than ${MAX_REDIRECTS} redirects.`);
    expect(asked).toHaveLength(MAX_REDIRECTS + 1);
  });
});

describe('what comes back', () => {
  it('is the body, whole, with its type', async () => {
    const { send } = fakeSend(() => ({
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: '{"resources":{}}',
    }));
    const fetched = await safeFetch(SEARCH, searchOptions(send));

    expect(fetched.contentType).toBe('application/json');
    expect(fetched.body.toString()).toBe('{"resources":{}}');
  });

  it('is busy on 429, with when to try again', async () => {
    const { send } = fakeSend(() => ({ status: 429, headers: { 'retry-after': '60' } }));
    const error = await failureOf(safeFetch(SEARCH, searchOptions(send)));

    expect(error.failure).toBe('busy');
    expect(error.retryAfter).toBe(60);
  });

  it("refuses any other status, such as Cloudflare's challenge", async () => {
    const { send } = fakeSend(() => ({
      status: 403,
      headers: { 'content-type': 'text/html', 'cf-mitigated': 'challenge' },
      body: '<title>Verifying your connection...</title>',
    }));
    const error = await failureOf(safeFetch(SEARCH, searchOptions(send)));

    expect(error.failure).toBe('status');
    expect(error.message).toBe('kegland.com.au answered 403.');
  });

  it.each([
    { case: 'a type not asked for', headers: { 'content-type': 'text/html' } },
    { case: 'no type', headers: {} },
    {
      case: 'compressed',
      headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' },
    },
  ])('refuses $case', async ({ headers }) => {
    const { send } = fakeSend(() => ({ headers }));
    const error = await failureOf(safeFetch(SEARCH, searchOptions(send)));

    expect(error.failure).toBe('wrong-type');
  });

  it('refuses a body over its limit, whether it says its size or not', async () => {
    const big = 'x'.repeat(1025);
    const said = fakeSend(() => ({
      headers: { 'content-type': 'application/json', 'content-length': '1025' },
      body: big,
    }));
    const unsaid = fakeSend(() => ({
      body: Readable.from(Array.from({ length: 5 }, () => Buffer.from('x'.repeat(300)))),
    }));

    expect((await failureOf(safeFetch(SEARCH, searchOptions(said.send)))).failure).toBe('too-big');
    expect((await failureOf(safeFetch(SEARCH, searchOptions(unsaid.send)))).failure).toBe(
      'too-big'
    );
  });

  it('refuses an answer too slow to start or to finish', async () => {
    const neverAnswers: Send = (_url, { signal }) =>
      new Promise((_resolve, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason))
      );
    const neverEnds = fakeSend(() => ({ body: new Readable({ read() {} }) }));

    for (const send of [neverAnswers, neverEnds.send]) {
      const error = await failureOf(safeFetch(SEARCH, searchOptions(send, { limitMs: 100 })));

      expect(error.failure).toBe('too-slow');
      expect(error.message).toBe('kegland.com.au took more than 0.1s.');
    }
  });

  it('stops at the deadline', async () => {
    const neverEnds = fakeSend(() => ({ body: new Readable({ read() {} }) }));
    const error = await failureOf(
      safeFetch(SEARCH, searchOptions(neverEnds.send, { signal: AbortSignal.timeout(100) }))
    );

    expect(error.failure).toBe('timed-out');
  });

  it('fails when the connection does', async () => {
    const send: Send = async () => {
      throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
    };
    const error = await failureOf(safeFetch(SEARCH, searchOptions(send)));

    expect(error.failure).toBe('failed');
    expect(error.message).toBe("Couldn't fetch from kegland.com.au (read ECONNRESET).");
  });
});

describe('the URLs allowed', () => {
  it.each([
    SEARCH.href,
    'https://kegland.com.au/search/suggest.json',
    'https://KEGLAND.com.au:443/search/suggest.json?q=x',
    IMAGE.href,
  ])('allows %s', (url) => {
    expect(checkUrl(new URL(url))).toBeNull();
  });

  it.each([
    ['http://kegland.com.au/search/suggest.json', "http: isn't https:"],
    ['https://kegland.com.au:8443/search/suggest.json', "port 8443 isn't 443"],
    ['https://user:pass@kegland.com.au/search/suggest.json', 'it has a user name or password'],
    ['https://203.0.114.1/search/suggest.json', 'its host is an IP address'],
    ['https://[2606:4700:4700::1111]/search/suggest.json', 'its host is an IP address'],
    ['https://kegland.com.au./search/suggest.json', "kegland.com.au. isn't allowed"],
    ['https://www.kegland.com.au/search/suggest.json', "www.kegland.com.au isn't allowed"],
    ['https://kegland.com.au/search', "/search isn't allowed on kegland.com.au"],
    ['https://kegland.com.au/cart.js', "/cart.js isn't allowed on kegland.com.au"],
    [
      'https://cdn.shopify.com/s/files/1/0000/0000/0000/files/x.png',
      "/s/files/1/0000/0000/0000/files/x.png isn't allowed on cdn.shopify.com",
    ],
    [
      'https://cdn.shopify.com/s/files/1/0667/3019/7248/../../../0000/x.png',
      "/s/files/1/0000/x.png isn't allowed on cdn.shopify.com",
    ],
  ])('refuses %s: %s', (url, reason) => {
    expect(checkUrl(new URL(url))).toBe(reason);
  });

  it('checks the first URL before asking anything', async () => {
    const { send, asked } = fakeSend(() => ({}));
    const error = await failureOf(
      safeFetch(new URL('http://kegland.com.au/search/suggest.json'), searchOptions(send))
    );

    expect(error.failure).toBe('refused');
    expect(asked).toHaveLength(0);
  });
});
