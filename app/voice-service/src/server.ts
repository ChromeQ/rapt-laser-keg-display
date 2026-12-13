// The service's HTTP API (docs/plans/2026-12-voice-service.md, API):
// - GET /health answers {"ok":true}, with no token, for Docker's health check.
// - POST /show runs a command for a tap, with the token, and answers with what
//   Home Assistant reads back.
//
// Each request ends with one line in the log: method, path, status and time
// taken, and for a command, its tap, action and outcome. Never headers or
// bodies, so never the token. A health check that passes gets no line, as
// Docker asks every 30s.
import crypto from 'node:crypto';
import http from 'node:http';

import { busyAnswer, type Answer, type Command, type CommandResult } from './commands.ts';
import { readShowRequest } from './request.ts';
import type { Tap } from './taps.ts';

// Each POST /show's deadline, from when it arrives (docs/plans/2026-12-voice-service.md,
// Deadline). Home Assistant waits 60s.
export const DEADLINE_MS = 45_000;
export const MAX_BODY_BYTES = 4 * 1024;

export type ServerOptions = {
  token: string;
  // The taps a request can name (taps.ts).
  taps: Tap[];
  // Runs a command, stopping where it is when the deadline's signal aborts.
  run: (command: Command, deadline: AbortSignal) => Promise<CommandResult>;
  // For the tests: a shorter deadline, and somewhere to keep the log.
  deadlineMs?: number;
  log?: (line: string) => void;
};

type Reply = {
  status: number;
  body: Answer | { ok: true } | { ok: false; code: string; message: string };
  headers?: http.OutgoingHttpHeaders;
  // For the log: the command, if the request was one, and how it went.
  command?: Command;
  outcome?: string;
};

// A mistake in the request or the setup. Those turned down before the body is
// read close the connection, so the body isn't read at all.
const refusal = (
  status: number,
  code: string,
  message: string,
  headers?: http.OutgoingHttpHeaders
): Reply => ({ status, body: { ok: false, code, message }, headers, outcome: code });

const digest = (text: string) => crypto.createHash('sha256').update(text).digest();

const BEARER = /^Bearer +(\S+) *$/i;

// Compared as SHA-256 digests, which are always the same length, so
// timingSafeEqual can compare them, and the time taken doesn't depend on how
// much of the token is right. A missing token and a wrong one are the same.
const hasToken = (authorization: string | undefined, expected: Buffer) =>
  crypto.timingSafeEqual(digest(BEARER.exec(authorization ?? '')?.[1] ?? ''), expected);

const isJson = (contentType: string | undefined) =>
  (contentType ?? '').split(';')[0]?.trim().toLowerCase() === 'application/json';

// The body, or 'too-large' as soon as it's over MAX_BODY_BYTES, whether it says
// its length or not.
const readBody = (request: http.IncomingMessage): Promise<Buffer | 'too-large'> => {
  if (Number(request.headers['content-length']) > MAX_BODY_BYTES) {
    return Promise.resolve('too-large');
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;

    request.on('data', (chunk: Buffer) => {
      size += chunk.length;

      if (size > MAX_BODY_BYTES) {
        request.pause();
        resolve('too-large');

        return;
      }

      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
};

const parseJson = (body: Buffer): { ok: true; value: unknown } | { ok: false } => {
  try {
    return { ok: true, value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) };
  } catch {
    return { ok: false };
  }
};

const send = (response: http.ServerResponse, reply: Reply) => {
  const text = JSON.stringify(reply.body);

  response.writeHead(reply.status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    ...reply.headers,
  });
  response.end(text);
};

export const createVoiceServer = (options: ServerOptions) => {
  const expected = digest(options.token);
  const deadlineMs = options.deadlineMs ?? DEADLINE_MS;
  const log = options.log ?? ((line: string) => console.log(`${new Date().toISOString()} ${line}`));
  // The taps with a request still running, by ID (docs/plans/2026-12-voice-service.md,
  // One request per tap at a time).
  const busy = new Set<string>();

  const show = async (request: http.IncomingMessage): Promise<Reply> => {
    const deadline = AbortSignal.timeout(deadlineMs);
    const close = { Connection: 'close' };

    if (!hasToken(request.headers.authorization, expected)) {
      return refusal(401, 'unauthorized', 'A valid token is needed.', {
        ...close,
        'WWW-Authenticate': 'Bearer',
      });
    }

    if (!isJson(request.headers['content-type'])) {
      return refusal(415, 'unsupported_media_type', 'The body must be application/json.', close);
    }

    let body: Buffer | 'too-large';

    try {
      body = await readBody(request);
    } catch {
      return refusal(400, 'invalid_request', "The body didn't arrive whole.");
    }

    if (body === 'too-large') {
      return refusal(413, 'too_large', `The body must be at most ${MAX_BODY_BYTES} bytes.`, close);
    }

    const json = parseJson(body);

    if (!json.ok) {
      return refusal(400, 'invalid_request', "The body isn't valid JSON.");
    }

    const read = readShowRequest(json.value, options.taps);

    if (!read.ok) {
      return refusal(400, 'invalid_request', read.message);
    }

    const { command } = read;
    const tapId = command.tap.deviceId;

    if (busy.has(tapId)) {
      return { status: 200, body: busyAnswer(command.tap), command, outcome: 'tap_busy' };
    }

    // Marked busy until the command ends, however it ends. It always ends by the
    // deadline, whether or not the caller is still there.
    busy.add(tapId);

    try {
      const { answer, failure } = await options.run(command, deadline);
      const outcome = !answer.ok
        ? answer.code
        : answer.library
          ? `${answer.display}, library ${answer.library.outcome}`
          : answer.display;

      return {
        status: 200,
        body: answer,
        command,
        outcome: failure ? `${outcome} (${failure})` : outcome,
      };
    } finally {
      busy.delete(tapId);
    }
  };

  const route = async (request: http.IncomingMessage, path: string): Promise<Reply> => {
    if (path === '/health') {
      return request.method === 'GET'
        ? { status: 200, body: { ok: true } }
        : refusal(405, 'method_not_allowed', '/health takes GET.', { Allow: 'GET' });
    }

    if (path === '/show') {
      return request.method === 'POST'
        ? show(request)
        : refusal(405, 'method_not_allowed', '/show takes POST.', { Allow: 'POST' });
    }

    return refusal(404, 'not_found', 'There is nothing here.');
  };

  const handle = async (request: http.IncomingMessage, response: http.ServerResponse) => {
    const started = performance.now();
    const path = new URL(request.url ?? '/', 'http://voice-service').pathname.slice(0, 100);
    let reply: Reply;

    try {
      reply = await route(request, path);
    } catch (error) {
      // The details go only to the log.
      log(`${request.method} ${path} failed: ${error instanceof Error ? error.stack : error}`);
      reply = refusal(500, 'internal', 'Something went wrong in the voice service.');
    }

    // Home Assistant may have stopped waiting, as when its own time limit passed.
    const callerGone = response.destroyed;

    if (!callerGone) {
      send(response, reply);
    }

    if (path === '/health' && reply.status === 200) {
      return;
    }

    const parts = [
      request.method,
      path,
      reply.status,
      `${Math.round(performance.now() - started)}ms`,
      reply.command && `${reply.command.tap.deviceId} ${reply.command.action}`,
      reply.outcome,
      callerGone && '(the caller had gone)',
    ];

    log(parts.filter(Boolean).join(' '));
  };

  return http.createServer((request, response) => void handle(request, response));
};
