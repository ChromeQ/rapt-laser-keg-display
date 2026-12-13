import http from 'node:http';
import type { AddressInfo } from 'node:net';

import type { KegLines } from '@chromeq/davbar-web/keg-states';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { registerFonts, webFontsDirectory } from '../src/canvas.ts';
import { runCommand, type Answer, type Command, type CommandResult } from '../src/commands.ts';
import { createVoiceServer, DEADLINE_MS, type ServerOptions } from '../src/server.ts';
import { startFakeTap, tapReplies, type FakeTap, type Received, type Reply } from './fake-tap.ts';

const token = 'test-token-0123456789abcdef0123456789abcdef';
const lines: KegLines = { empty: ['Gone too soon'], ready: ['Coming soon'] };

type Answered = { status: number; headers: http.IncomingHttpHeaders; text: string; json: unknown };

type Service = { port: number; logs: string[]; close: () => Promise<void> };

const running: Array<{ close: () => Promise<void> }> = [];

afterEach(async () => {
  await Promise.all(running.splice(0).map((each) => each.close()));
});

beforeAll(() => {
  registerFonts(webFontsDirectory());
});

// Tap 1, unless id says another.
const startTap = async (reply: (request: Received) => Reply = tapReplies(), id = 1) => {
  const fake = await startFakeTap(reply, { deviceId: `tap${id}`, deviceName: `Tap ${id}` });
  running.push(fake);

  return fake;
};

// The service for these taps, running their commands for real unless run is given.
const startService = async (
  taps: FakeTap[],
  options: Partial<Pick<ServerOptions, 'run' | 'deadlineMs'>> = {}
): Promise<Service> => {
  const logs: string[] = [];
  const server = createVoiceServer({
    token,
    taps: taps.map((fake) => fake.tap),
    run: (command, deadline) => runCommand(command, { lines, signal: deadline }),
    log: (line) => logs.push(line),
    ...options,
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const service = {
    port: (server.address() as AddressInfo).port,
    logs,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };

  running.push(service);

  return service;
};

type Call = {
  method?: string;
  path?: string;
  headers?: http.OutgoingHttpHeaders;
  body?: string | Buffer;
};

// A request as Home Assistant's rest_command makes it, unless the call says otherwise.
const call = (service: Service, { method = 'POST', path = '/show', headers, body }: Call) =>
  new Promise<Answered>((resolve, reject) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port: service.port,
        method,
        path,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          ...headers,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];

        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');

          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            text,
            json: JSON.parse(text),
          });
        });
      }
    );

    request.on('error', reject);
    request.end(body);
  });

const show = (service: Service, body: unknown, headers?: http.OutgoingHttpHeaders) =>
  call(service, { body: JSON.stringify(body), headers });

const kegReady = (tap = 'tap1') => ({ tap, action: 'keg-state', state: 'ready' });

const sentAnswer = (id = 1): Answer => ({
  ok: true,
  speech: `Sent Keg ready to Tap ${id}.`,
  tap: `tap${id}`,
  display: 'sent',
  product: null,
  library: null,
});

// A tap that gives its status, then never confirms the picture.
const hangsOnImage = (request: Received): Reply =>
  request.method === 'POST' ? { hang: true } : tapReplies()(request);

describe('GET /health', () => {
  it('answers with no token, and says nothing more', async () => {
    const service = await startService([await startTap()]);
    const response = await call(service, {
      method: 'GET',
      path: '/health',
      headers: { Authorization: '' },
    });

    expect(response.status).toBe(200);
    expect(response.json).toEqual({ ok: true });
  });

  // Docker asks every 30s, so a line each time would bury the requests.
  it('leaves a health check that passes out of the log', async () => {
    const service = await startService([await startTap()]);

    await call(service, { method: 'GET', path: '/health' });
    await call(service, { method: 'GET', path: '/health' });

    expect(service.logs).toEqual([]);
  });

  it('takes only GET, and logs the request that used another method', async () => {
    const service = await startService([await startTap()]);
    const response = await call(service, { path: '/health' });

    expect(response.status).toBe(405);
    expect(response.headers.allow).toBe('GET');
    expect(response.json).toMatchObject({ ok: false, code: 'method_not_allowed' });
    expect(service.logs).toEqual([
      expect.stringMatching(/^POST \/health 405 \d+ms method_not_allowed$/),
    ]);
  });
});

describe('POST /show, turned down', () => {
  it.each([
    { case: 'no token', authorization: '' },
    { case: 'a wrong token', authorization: `Bearer ${token.slice(0, -1)}x` },
    { case: 'the token in another scheme', authorization: `Basic ${token}` },
    { case: 'the token with more after it', authorization: `Bearer ${token} more` },
  ])('needs the token: $case gets the same 401', async ({ authorization }) => {
    const run = vi.fn();
    const tap = await startTap();
    const service = await startService([tap], { run });
    const response = await show(service, kegReady(), { Authorization: authorization });

    expect(response.status).toBe(401);
    expect(response.headers['www-authenticate']).toBe('Bearer');
    expect(response.json).toEqual({
      ok: false,
      code: 'unauthorized',
      message: 'A valid token is needed.',
    });
    expect(run).not.toHaveBeenCalled();
    expect(tap.received).toHaveLength(0);
  });

  it('takes the scheme in any case, as HTTP allows', async () => {
    const service = await startService([await startTap()]);
    const response = await show(service, kegReady(), { Authorization: `bearer ${token}` });

    expect(response.status).toBe(200);
  });

  it.each([
    {
      case: 'not JSON',
      call: { headers: { 'Content-Type': 'text/plain' }, body: '{}' },
      status: 415,
      code: 'unsupported_media_type',
    },
    {
      case: 'over 4 KiB',
      call: { body: JSON.stringify({ ...kegReady(), pad: 'x'.repeat(4096) }) },
      status: 413,
      code: 'too_large',
    },
    {
      case: 'over 4 KiB without saying so',
      call: { headers: { 'Transfer-Encoding': 'chunked' }, body: 'x'.repeat(4097) },
      status: 413,
      code: 'too_large',
    },
    {
      case: 'malformed JSON',
      call: { body: '{"tap": "tap1",' },
      status: 400,
      code: 'invalid_request',
    },
    {
      case: 'not UTF-8',
      call: { body: Buffer.from([0x7b, 0xff, 0x7d]) },
      status: 400,
      code: 'invalid_request',
    },
    {
      case: 'an unknown tap',
      call: { body: JSON.stringify(kegReady('tap9')) },
      status: 400,
      code: 'invalid_request',
    },
    { case: 'GET', call: { method: 'GET' }, status: 405, code: 'method_not_allowed' },
    { case: 'an unknown path', call: { path: '/shows' }, status: 404, code: 'not_found' },
  ])('turns down $case', async ({ call: request, status, code }) => {
    const run = vi.fn();
    const service = await startService([await startTap()], { run });
    const response = await call(service, request);

    expect(response.status).toBe(status);
    expect(response.json).toMatchObject({ ok: false, code });
    expect(run).not.toHaveBeenCalled();
  });

  it('names the field that’s wrong', async () => {
    const service = await startService([await startTap()]);
    const response = await show(service, { ...kegReady(), state: 'full' });

    expect(response.json).toEqual({
      ok: false,
      code: 'invalid_request',
      message: '"state" must be empty or ready.',
    });
  });

  it('never puts the token, the body or a stack trace in an answer or the log', async () => {
    const marker = 'value-to-look-for';
    const service = await startService([await startTap()]);
    const answers = await Promise.all([
      show(service, { ...kegReady(), state: marker }),
      show(service, { ...kegReady(), [marker]: 1 }),
      show(service, kegReady(), { Authorization: `Bearer ${marker}${token}` }),
      call(service, { body: `{"${marker}"` }),
      call(service, { body: JSON.stringify({ pad: marker.repeat(500) }) }),
      call(service, { path: '/health', method: 'GET' }),
    ]);
    const everything = [...answers.map((answer) => answer.text), ...service.logs].join('\n');

    expect(everything).not.toContain(token);
    expect(everything).not.toMatch(/\n\s+at /);
    expect(service.logs.join('\n')).not.toContain(marker);
  });
});

describe('POST /show, running a command', () => {
  it('puts Keg ready on the tap, and answers with what to say', async () => {
    const tap = await startTap();
    const service = await startService([tap]);
    const response = await show(service, kegReady());

    expect(response.status).toBe(200);
    expect(response.json).toEqual(sentAnswer());
    expect(tap.received.map((request) => request.url.pathname)).toEqual(['/status', '/image']);
    expect(service.logs).toEqual([
      expect.stringMatching(/^POST \/show 200 \d+ms tap1 keg-state sent$/),
    ]);
  });

  it('answers a failure with 200 and a sentence to say, with the details in the log', async () => {
    const service = await startService([await startTap(() => ({ status: 500, body: '' }))]);
    const response = await show(service, kegReady());

    expect(response.status).toBe(200);
    expect(response.json).toEqual({
      ok: false,
      code: 'tap_refused',
      speech: 'Tap 1 answered with an error, so nothing was sent.',
    });
    expect(service.logs[0]).toMatch(
      /^POST \/show 200 \d+ms tap1 keg-state tap_refused \(Tap 1 answered GET \/status with status 500\.\)$/
    );
  });

  it('gives each request 45s', () => {
    expect(DEADLINE_MS).toBe(45_000);
  });

  it('answers timed_out at the deadline when the tap never answers', async () => {
    const service = await startService([await startTap(() => ({ hang: true }))], {
      deadlineMs: 300,
    });
    const started = performance.now();
    const response = await show(service, kegReady());
    const took = performance.now() - started;

    expect(response.json).toEqual({
      ok: false,
      code: 'timed_out',
      speech: 'That took too long, so nothing was sent to Tap 1.',
    });
    expect(took).toBeGreaterThanOrEqual(290);
    expect(took).toBeLessThan(1_000);
  });
});

describe('POST /show, for a beer', () => {
  it('runs the beer command with the name tidied, and logs what became of the library save', async () => {
    const run = vi.fn(async (): Promise<CommandResult> => ({
      answer: {
        ok: true,
        speech: 'Sent Sour Batch Kids to Tap 1, and saved it to its library.',
        tap: 'tap1',
        display: 'sent',
        product: { title: 'Sour Batch Kids' },
        library: { outcome: 'saved' },
      },
      failure: null,
    }));
    const service = await startService([await startTap()], { run });
    const response = await show(service, {
      tap: 'tap1',
      action: 'beer',
      source: 'kegland',
      query: ' Sour Batch Kids. ',
    });

    expect(response.status).toBe(200);
    expect(response.json).toMatchObject({ ok: true, library: { outcome: 'saved' } });
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'beer', source: 'kegland', query: 'Sour Batch Kids' }),
      expect.any(AbortSignal)
    );
    expect(service.logs).toEqual([
      expect.stringMatching(/^POST \/show 200 \d+ms tap1 beer sent, library saved$/),
    ]);
  });
});

describe('POST /show, for a library beer', () => {
  it('runs the library command for every tap, and logs how it went without the name', async () => {
    const run = vi.fn(async (): Promise<CommandResult> => ({
      answer: {
        ok: false,
        code: 'not_in_library',
        speech: "I couldn't find Berlin Lager in the library.",
      },
      failure: "No beer's name fits.",
    }));
    const taps = [await startTap(), await startTap(tapReplies(), 2)];
    const service = await startService(taps, { run });
    const response = await show(service, {
      tap: 'tap1',
      action: 'library',
      query: 'Berlin Lager.',
    });

    expect(response.status).toBe(200);
    expect(response.json).toEqual({
      ok: false,
      code: 'not_in_library',
      speech: "I couldn't find Berlin Lager in the library.",
    });
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'library',
        query: 'Berlin Lager',
        taps: expect.any(Array),
      }),
      expect.any(AbortSignal)
    );
    expect(service.logs).toEqual([
      expect.stringMatching(
        /^POST \/show 200 \d+ms tap1 library not_in_library \(No beer's name fits\.\)$/
      ),
    ]);
  });
});

describe('one request per tap at a time', () => {
  it('turns down a second request for a busy tap straight away, but not one for another tap', async () => {
    // Tap 1's command runs until it's let go, however fast the machine draws.
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    const run = vi.fn(async (command: Command): Promise<CommandResult> => {
      if (command.tap.deviceId === 'tap1') {
        await held;
      }

      return { answer: sentAnswer(command.tap.deviceId === 'tap1' ? 1 : 2), failure: null };
    });
    const service = await startService(
      [await startTap(tapReplies(), 1), await startTap(tapReplies(), 2)],
      {
        run,
      }
    );
    const first = show(service, kegReady('tap1'));

    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));

    const started = performance.now();
    const second = await show(service, kegReady('tap1'));

    expect(performance.now() - started).toBeLessThan(200);
    expect(second.json).toEqual({
      ok: false,
      code: 'tap_busy',
      speech: 'Tap 1 is still busy with the last request, so nothing was sent.',
    });
    expect((await show(service, kegReady('tap2'))).json).toEqual(sentAnswer(2));
    letGo();
    expect((await first).json).toEqual(sentAnswer(1));
    expect((await show(service, kegReady('tap1'))).json).toEqual(sentAnswer(1));
  });

  // Each run stops being a request for the tap however it ends, so the next
  // request for it goes ahead.
  const nextIsNotBusy = async (service: Service) => {
    const next = await show(service, kegReady());

    expect(next.json).not.toMatchObject({ code: 'tap_busy' });
  };

  it('frees the tap after a request that worked, and one that failed', async () => {
    const results: CommandResult[] = [
      { answer: sentAnswer(), failure: null },
      { answer: { ok: false, code: 'tap_unreachable', speech: '…' }, failure: 'no answer' },
      { answer: sentAnswer(), failure: null },
    ];
    const service = await startService([await startTap()], {
      run: async () => results.shift() ?? { answer: sentAnswer(), failure: null },
    });

    expect((await show(service, kegReady())).json).toMatchObject({ ok: true });
    expect((await show(service, kegReady())).json).toMatchObject({ code: 'tap_unreachable' });
    await nextIsNotBusy(service);
  });

  it('frees the tap after a request that threw, answering 500 with no details', async () => {
    let calls = 0;
    const service = await startService([await startTap()], {
      run: async () => {
        calls += 1;

        if (calls === 1) {
          throw new Error('Something unexpected');
        }

        return { answer: sentAnswer(), failure: null };
      },
    });
    const response = await show(service, kegReady());

    expect(response.status).toBe(500);
    expect(response.json).toEqual({
      ok: false,
      code: 'internal',
      message: 'Something went wrong in the voice service.',
    });
    // The details go only to the log.
    expect(service.logs[0]).toMatch(/^POST \/show failed: Error: Something unexpected\n\s+at /);
    await nextIsNotBusy(service);
  });

  it('frees the tap after a request that hit its deadline', async () => {
    const service = await startService([await startTap(hangsOnImage)], { deadlineMs: 200 });

    expect((await show(service, kegReady())).json).toMatchObject({ code: 'timed_out' });
    await nextIsNotBusy(service);
  });

  it('finishes a request whose caller stopped waiting, then frees the tap', async () => {
    // A command that runs until the deadline, as one waiting on a tap does
    const run = vi.fn(
      (_command: Command, deadline: AbortSignal) =>
        new Promise<CommandResult>((resolve) =>
          deadline.addEventListener('abort', () =>
            resolve({
              answer: { ok: false, code: 'timed_out', speech: '…' },
              failure: 'The deadline passed.',
            })
          )
        )
    );
    const service = await startService([await startTap()], { deadlineMs: 300, run });
    const request = http.request({
      host: '127.0.0.1',
      port: service.port,
      method: 'POST',
      path: '/show',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });

    request.on('error', () => {});
    request.end(JSON.stringify(kegReady()));
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    request.destroy();

    await vi.waitFor(() =>
      expect(service.logs).toEqual([
        expect.stringMatching(
          /^POST \/show 200 \d+ms tap1 keg-state timed_out .*\(the caller had gone\)$/
        ),
      ])
    );
    await nextIsNotBusy(service);
  });
});
