// A tap on 127.0.0.1 for the tests. It keeps every request it gets, whole, and
// answers as each test says.
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import type { Tap } from '../src/taps.ts';

export type Received = {
  method: string;
  url: URL;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
};

// The answer: its status (200 if not given), and json, a body, or bytes, such
// as a JPEG. hang never answers.
export type Reply = {
  status?: number;
  json?: unknown;
  body?: string;
  bytes?: Uint8Array;
  headers?: http.OutgoingHttpHeaders;
  hang?: boolean;
};

export type FakeTap = { tap: Tap; received: Received[]; close: () => Promise<void> };

// tap1 unless it's given another ID and name.
export const startFakeTap = async (
  reply: (request: Received) => Reply,
  { deviceId = 'tap1', deviceName = 'Tap 1' } = {}
): Promise<FakeTap> => {
  const received: Received[] = [];
  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];

    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const got: Received = {
        method: request.method ?? '',
        url: new URL(request.url ?? '/', 'http://fake-tap'),
        headers: request.headers,
        body: Buffer.concat(chunks),
      };

      received.push(got);
      const answer = reply(got);

      if (answer.hang) {
        return;
      }

      response.writeHead(answer.status ?? 200, {
        'Content-Type': 'application/json',
        ...answer.headers,
      });
      response.end(answer.bytes ?? answer.body ?? JSON.stringify(answer.json ?? {}));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    tap: { deviceName, deviceId, url: `http://127.0.0.1:${port}/` },
    received,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
};

// A tap with nothing listening at its address.
export const closedTap = async (): Promise<Tap> => {
  const fake = await startFakeTap(() => ({}));
  await fake.close();

  return fake.tap;
};

// Answers as the firmware's: GET /status with the layout, and the picture's
// source (as the tap keeps it, a string) and when it was sent, success for POST
// /image, and for POST /library, a new beer saved unless library says otherwise.
export const SAVED: Reply = { json: { success: true, id: '0a1b2c3d', saved: true, count: 1 } };

export const tapReplies =
  ({
    noLaser = false,
    source = null,
    updated = null,
    library = SAVED,
  }: {
    noLaser?: boolean;
    source?: string | null;
    updated?: string | null;
    library?: Reply;
  } = {}) =>
  (request: Received): Reply => {
    if (request.method === 'GET' && request.url.pathname === '/status') {
      return {
        json: { hostname: 'davbar-tap1', image: { size: 80_000, updated, source }, noLaser },
      };
    }

    if (request.method === 'POST' && request.url.pathname === '/image') {
      return { json: { success: true, message: 'Image uploaded.' } };
    }

    if (request.method === 'POST' && request.url.pathname === '/library') {
      return library;
    }

    return { status: 404, body: 'Not found' };
  };

// A POST /library's form, read back: its parts by name.
export const formOf = (request: Received) =>
  new Request('http://fake-tap/library', {
    method: 'POST',
    headers: { 'Content-Type': request.headers['content-type'] ?? '' },
    body: new Uint8Array(request.body),
  }).formData();
