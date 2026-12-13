// The only way the service reaches the internet (docs/plans/2026-12-voice-service.md,
// Fetching from KegLand safely). The service shares the Pi's network, so a
// request sent somewhere it shouldn't go could reach Home Assistant on
// 127.0.0.1:8123, the router, or the taps. So:
//
// 1. Only allowed URLs: KegLand's search, and its pictures on Shopify's CDN
//    (checkUrl). https on port 443, an exact host name (never an IP address,
//    which Node doesn't look up), and no user name or password.
// 2. The address is checked inside the connection that uses it: Node calls the
//    request's lookup (safeLookup) while it opens the socket, and only addresses
//    that pass are handed to it. There's no second lookup, so DNS can't answer
//    differently between the check and the connection (rebinding).
// 3. Only global unicast addresses (isPublicAddress), and one refused address
//    refuses the whole answer.
// 4. TLS, as Node checks by default: the certificate must be valid for the name.
//    A device on the LAN can't present one for kegland.com.au.
// 5. Redirects are followed here, each checked as above, at most MAX_REDIRECTS.
// 6. Each request has its own connection (agent: false), never Node's shared
//    agent, which is the one that can use HTTP(S)_PROXY.
// 7. Each request has a time limit and a size limit, and only takes the types
//    it asks for.
import dns from 'node:dns';
import type { IncomingHttpHeaders } from 'node:http';
import https from 'node:https';
import net from 'node:net';
import type { Readable } from 'node:stream';

// Says what's asking, as KegLand asks of automated requests. A browser's user
// agent gets Cloudflare's "Verifying your connection" page instead of JSON.
export const USER_AGENT = 'keg-display-voice-service/1.0 (home automation)';

export const MAX_REDIRECTS = 3;

// Exact host names, and the paths allowed on each.
const ALLOWED = [
  { host: 'kegland.com.au', allows: (path: string) => path === '/search/suggest.json' },
  // KegLand's own files: its store's folder on Shopify's CDN
  {
    host: 'cdn.shopify.com',
    allows: (path: string) => path.startsWith('/s/files/1/0667/3019/7248/'),
  },
];

// Why the URL isn't allowed, or null if it is. The URL is already normalised,
// with its host in lower case and any "." and ".." segments resolved.
export const checkUrl = (url: URL): string | null => {
  if (url.protocol !== 'https:') {
    return `${url.protocol} isn't https:`;
  }

  if (url.port !== '') {
    return `port ${url.port} isn't 443`;
  }

  if (url.username || url.password) {
    return 'it has a user name or password';
  }

  if (net.isIP(url.hostname) || url.hostname.startsWith('[')) {
    return 'its host is an IP address';
  }

  const allowed = ALLOWED.find((each) => each.host === url.hostname);

  if (!allowed) {
    return `${url.hostname} isn't allowed`;
  }

  return allowed.allows(url.pathname) ? null : `${url.pathname} isn't allowed on ${url.hostname}`;
};

// Which addresses may be connected to: only global unicast, by the IANA IPv4
// and IPv6 Special-Purpose Address Registries as of 2026-12-01 (also written
// out in docs/voice-service.md).
//
// IPv4: any address outside these blocks. A few are reachable from the
// internet (such as AS112), but refusing them costs nothing here.
const REFUSED_IPV4 = new net.BlockList();

for (const [network, prefix] of [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // shared address space (carrier-grade NAT)
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link local
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.31.196.0', 24], // AS112
  ['192.52.193.0', 24], // AMT
  ['192.88.99.0', 24], // 6to4 relay anycast
  ['192.168.0.0', 16], // private
  ['192.175.48.0', 24], // AS112
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 3], // multicast, reserved and broadcast
] as const) {
  REFUSED_IPV4.addSubnet(network, prefix, 'ipv4');
}

// IPv6: only global unicast (2000::/3), outside the special-purpose blocks
// within it. That refuses ::, ::1, IPv4-compatible addresses, NAT64
// (64:ff9b::/96, 64:ff9b:1::/48), 100::/64, unique local (fc00::/7), link local
// (fe80::/10) and multicast (ff00::/8), all outside 2000::/3.
const GLOBAL_UNICAST = new net.BlockList();

GLOBAL_UNICAST.addSubnet('2000::', 3, 'ipv6');

const SPECIAL_IN_GLOBAL = new net.BlockList();

for (const [network, prefix] of [
  ['2001::', 23], // IETF protocol assignments, including Teredo, benchmarking and ORCHID
  ['2001:db8::', 32], // documentation
  ['3fff::', 20], // documentation
  ['2002::', 16], // 6to4, which carries an IPv4 address inside
] as const) {
  SPECIAL_IN_GLOBAL.addSubnet(network, prefix, 'ipv6');
}

// IPv4-mapped IPv6 (::ffff:0:0/96) is judged by the IPv4 rule: BlockList
// checks its IPv4 rules against a mapped address's IPv4 address, in either
// form (::ffff:127.0.0.1 or ::ffff:7f00:1).
const IPV4_MAPPED = new net.BlockList();

IPV4_MAPPED.addSubnet('::ffff:0:0', 96, 'ipv6');

export const isPublicAddress = (address: string): boolean => {
  // net.isIP accepts a zone ID (fe80::1%eth0), which BlockList then ignores.
  if (address.includes('%')) {
    return false;
  }

  switch (net.isIP(address)) {
    case 4:
      return !REFUSED_IPV4.check(address, 'ipv4');
    case 6:
      return IPV4_MAPPED.check(address, 'ipv6')
        ? !REFUSED_IPV4.check(address, 'ipv6')
        : GLOBAL_UNICAST.check(address, 'ipv6') && !SPECIAL_IN_GLOBAL.check(address, 'ipv6');
    default:
      return false;
  }
};

// Why a lookup's answer is refused, or null if every address in it is public.
export const checkAnswer = (addresses: dns.LookupAddress[]): string | null => {
  if (addresses.length === 0) {
    return 'it has no address';
  }

  const refused = addresses.find(({ address }) => !isPublicAddress(address));

  return refused ? `it has ${refused.address}, which isn't a public address` : null;
};

// A name the lookup wouldn't connect to, as safeLookup's error.
export class RefusedAddressError extends Error {
  readonly code = 'EREFUSEDADDRESS';

  constructor(hostname: string, reason: string) {
    super(`${hostname} was refused: ${reason}.`);
    this.name = 'RefusedAddressError';
  }
}

// Every address for a name, as the system resolves it (getaddrinfo).
export type Resolve = (
  hostname: string,
  callback: (error: NodeJS.ErrnoException | null, addresses: dns.LookupAddress[]) => void
) => void;

const systemResolve: Resolve = (hostname, callback) =>
  dns.lookup(hostname, { all: true, order: 'verbatim' }, callback);

// The lookup Node calls while it opens a request's socket: it resolves the
// name, checks every address, and hands Node only addresses that passed. Node
// asks for one address, or for all of them (all: true, to try IPv4 and IPv6 in
// turn), and gets the same answer either way.
export const safeLookup =
  (resolve: Resolve = systemResolve): net.LookupFunction =>
  (hostname, options, callback) => {
    resolve(hostname, (error, addresses) => {
      if (error) {
        callback(error, '');

        return;
      }

      const refusal = checkAnswer(addresses);

      if (refusal) {
        callback(new RefusedAddressError(hostname, refusal), '');

        return;
      }

      const family =
        options.family === 4 || options.family === 'IPv4'
          ? 4
          : options.family === 6 || options.family === 'IPv6'
            ? 6
            : 0;
      const wanted = family ? addresses.filter((each) => each.family === family) : addresses;
      const [first] = wanted;

      if (!first) {
        callback(
          Object.assign(new Error(`${hostname} has no IPv${family} address.`), {
            code: 'ENOTFOUND',
          }),
          ''
        );
      } else if (options.all) {
        callback(null, wanted);
      } else {
        callback(null, first.address, first.family);
      }
    });
  };

// One request, its answer not yet read.
export type Sent = { status: number; headers: IncomingHttpHeaders; body: Readable };

export type Send = (url: URL, request: { accept: string; signal: AbortSignal }) => Promise<Sent>;

// Sends a request with node:https, on its own connection, through lookup. port
// is only ever 443, but for a test.
export const httpsSend =
  (lookup: net.LookupFunction = safeLookup(), port = 443): Send =>
  (url, { accept, signal }) =>
    new Promise((resolve, reject) => {
      const request = https.request(
        {
          hostname: url.hostname,
          port,
          path: `${url.pathname}${url.search}`,
          method: 'GET',
          headers: { 'User-Agent': USER_AGENT, Accept: accept, 'Accept-Encoding': 'identity' },
          agent: false,
          lookup,
          servername: url.hostname,
          signal,
        },
        (response) =>
          resolve({ status: response.statusCode ?? 0, headers: response.headers, body: response })
      );

      request.on('error', reject);
      request.end();
    });

// Why a fetch didn't work:
// - refused: a URL or redirect that isn't allowed;
// - refused-address: the name has an address that isn't public;
// - busy: 429, too many requests (retryAfter, if it says when to try again);
// - status: any other answer but 200;
// - wrong-type: not a type that was asked for, or compressed;
// - too-big: over the size limit;
// - too-slow: over the time limit;
// - timed-out: the request's deadline passed first;
// - failed: no connection, TLS, or the connection dropped.
export type FetchFailure =
  | 'refused'
  | 'refused-address'
  | 'busy'
  | 'status'
  | 'wrong-type'
  | 'too-big'
  | 'too-slow'
  | 'timed-out'
  | 'failed';

export class FetchError extends Error {
  readonly failure: FetchFailure;
  // For busy: the seconds Retry-After gave, if it did.
  readonly retryAfter: number | null;

  constructor(
    failure: FetchFailure,
    message: string,
    options?: ErrorOptions & { retryAfter?: number | null }
  ) {
    super(message, options);
    this.name = 'FetchError';
    this.failure = failure;
    this.retryAfter = options?.retryAfter ?? null;
  }
}

export type FetchOptions = {
  // The media types taken, such as application/json.
  accept: string[];
  maxBytes: number;
  // The step's own limit (docs/plans/2026-12-voice-service.md, Deadline).
  limitMs: number;
  // The request's deadline.
  signal?: AbortSignal;
  // For the tests: sends without the internet.
  send?: Send;
};

export type Fetched = { url: URL; contentType: string; body: Buffer };

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

const mediaType = (header: string | undefined) =>
  (header ?? '').split(';')[0]?.trim().toLowerCase() ?? '';

// The body, stopping as soon as it's over maxBytes, or when signal aborts.
const readBody = async (body: Readable, maxBytes: number, signal: AbortSignal) => {
  const stop = () => body.destroy(signal.reason);

  signal.addEventListener('abort', stop, { once: true });

  try {
    const chunks: Buffer[] = [];
    let size = 0;

    for await (const chunk of body) {
      size += (chunk as Buffer).length;

      if (size > maxBytes) {
        body.destroy();

        return null;
      }

      chunks.push(chunk as Buffer);
    }

    return Buffer.concat(chunks);
  } finally {
    signal.removeEventListener('abort', stop);
  }
};

const fetchOnce = async (
  url: URL,
  options: FetchOptions,
  signal: AbortSignal,
  hops: number
): Promise<Fetched> => {
  const refusal = checkUrl(url);

  if (refusal) {
    throw new FetchError('refused', `Not fetching ${url.origin}${url.pathname}: ${refusal}.`);
  }

  // Nothing more is asked once the deadline or the time limit has passed.
  signal.throwIfAborted();

  const send = options.send ?? httpsSend();
  const { status, headers, body } = await send(url, { accept: options.accept.join(', '), signal });

  if (REDIRECTS.has(status)) {
    body.resume();

    if (hops >= MAX_REDIRECTS) {
      throw new FetchError('refused', `More than ${MAX_REDIRECTS} redirects.`);
    }

    if (!headers.location) {
      throw new FetchError('status', `A ${status} redirect with nowhere to go.`);
    }

    return fetchOnce(new URL(headers.location, url), options, signal, hops + 1);
  }

  if (status !== 200) {
    body.resume();
    const retryAfter = Number(headers['retry-after']);

    throw status === 429
      ? new FetchError('busy', `${url.hostname} answered 429, too many requests.`, {
          retryAfter: Number.isFinite(retryAfter) ? retryAfter : null,
        })
      : new FetchError('status', `${url.hostname} answered ${status}.`);
  }

  const contentType = mediaType(headers['content-type']);
  const encoding = (headers['content-encoding'] ?? 'identity').toLowerCase();

  if (!options.accept.includes(contentType) || encoding !== 'identity') {
    body.resume();

    throw new FetchError(
      'wrong-type',
      `${url.hostname} sent ${contentType || 'no type'}${encoding === 'identity' ? '' : `, ${encoding}`}, not ${options.accept.join(' or ')}.`
    );
  }

  if (Number(headers['content-length']) > options.maxBytes) {
    body.destroy();

    throw new FetchError('too-big', `${url.hostname} sent more than ${options.maxBytes} bytes.`);
  }

  const read = await readBody(body, options.maxBytes, signal);

  if (!read) {
    throw new FetchError('too-big', `${url.hostname} sent more than ${options.maxBytes} bytes.`);
  }

  return { url, contentType, body: read };
};

// GET an allowed URL: its body, once it's whole, with its type.
export const safeFetch = async (start: URL, options: FetchOptions): Promise<Fetched> => {
  const limit = AbortSignal.timeout(options.limitMs);
  const signal = options.signal ? AbortSignal.any([options.signal, limit]) : limit;

  try {
    return await fetchOnce(new URL(start), options, signal, 0);
  } catch (error) {
    if (error instanceof FetchError) {
      throw error;
    }

    const host = new URL(start).hostname;

    if (options.signal?.aborted) {
      throw new FetchError('timed-out', `The deadline passed while fetching from ${host}.`, {
        cause: error,
      });
    }

    if (limit.aborted) {
      throw new FetchError('too-slow', `${host} took more than ${options.limitMs / 1000}s.`, {
        cause: error,
      });
    }

    if (error instanceof RefusedAddressError) {
      throw new FetchError('refused-address', error.message, { cause: error });
    }

    throw new FetchError(
      'failed',
      `Couldn't fetch from ${host} (${error instanceof Error ? error.message : error}).`,
      { cause: error }
    );
  }
};
