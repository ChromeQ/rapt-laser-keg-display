import type { KegLines } from '@chromeq/davbar-web/keg-states';
import { sourceText } from '@chromeq/davbar-web/picture-source';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { registerFonts, webFontsDirectory } from '../src/canvas.ts';
import { showKegState } from '../src/commands.ts';
import { drawKegPicture } from '../src/keg-picture.ts';
import { closedTap, startFakeTap, tapReplies, type FakeTap, type Reply } from './fake-tap.ts';

const lines: KegLines = {
  empty: ['Gone too soon', 'Tapped out'],
  ready: ['Something’s brewing', 'Coming soon'],
};

// 6:30pm on 1 Dec 2026, and pickLine always taking the first line it can.
const now = () => new Date(2026, 11, 1, 18, 30);
const context = { lines, now, random: () => 0 };

let fake: FakeTap | null = null;

const start = async (reply: Parameters<typeof startFakeTap>[0]) => {
  fake = await startFakeTap(reply);

  return fake;
};

beforeAll(() => {
  registerFonts(webFontsDirectory());
});

afterEach(async () => {
  await fake?.close();
  fake = null;
});

const uploadOf = (tap: FakeTap) => tap.received.find((request) => request.method === 'POST');

describe('the keg-state command', () => {
  it('asks the tap, then sends Keg empty for the square with its source, and says so', async () => {
    const tap = await start(tapReplies());
    const result = await showKegState(
      { action: 'keg-state', tap: tap.tap, state: 'empty', date: 'today' },
      context
    );

    expect(result.answer).toEqual({
      ok: true,
      speech: 'Sent Keg empty to Tap 1.',
      tap: 'tap1',
      display: 'sent',
      product: null,
      library: null,
    });
    expect(result.failure).toBeNull();
    expect(tap.received.map((request) => `${request.method} ${request.url.pathname}`)).toEqual([
      'GET /status',
      'POST /image',
    ]);

    const upload = uploadOf(tap);

    expect(JSON.parse(upload?.url.searchParams.get('source') ?? '')).toEqual({
      kind: 'keg',
      state: 'empty',
      line: 'Gone too soon',
      date: now().toISOString(),
    });
    // The picture as drawn, in the panel's colours
    expect(new Uint8Array(upload?.body ?? [])).toEqual(
      drawKegPicture('empty', 'Gone too soon', now(), false).bytes
    );
  });

  it('draws Keg ready for the whole screen on a tap with no laser on purpose', async () => {
    const tap = await start(tapReplies({ noLaser: true }));
    const result = await showKegState(
      { action: 'keg-state', tap: tap.tap, state: 'ready', date: 'today' },
      context
    );

    expect(result.answer.speech).toBe('Sent Keg ready to Tap 1.');
    expect(result.picture).toMatchObject({ line: 'Something’s brewing', wholeScreen: true });
    expect(uploadOf(tap)?.body.length).toBe(120_000);
  });

  it('never takes the line the tap shows for the same state', async () => {
    const onTheTap = sourceText({
      kind: 'keg',
      state: 'empty',
      line: 'Gone too soon',
      date: new Date(2026, 10, 9, 12).toISOString(),
    });
    const tap = await start(tapReplies({ source: onTheTap }));
    const result = await showKegState(
      { action: 'keg-state', tap: tap.tap, state: 'empty', date: 'today' },
      context
    );

    expect(result.picture?.line).toBe('Tapped out');
  });

  it('dates it yesterday at midday when asked', async () => {
    const tap = await start(tapReplies());
    const result = await showKegState(
      { action: 'keg-state', tap: tap.tap, state: 'empty', date: 'yesterday' },
      context
    );
    const yesterdayMidday = new Date(2026, 10, 30, 12);

    expect(result.picture?.date).toEqual(yesterdayMidday);
    expect(JSON.parse(uploadOf(tap)?.url.searchParams.get('source') ?? '').date).toBe(
      yesterdayMidday.toISOString()
    );
  });
});

describe('the keg-state command, when it goes wrong', () => {
  it("says nothing was sent when the tap doesn't answer", async () => {
    const result = await showKegState(
      { action: 'keg-state', tap: await closedTap(), state: 'empty', date: 'today' },
      context
    );

    expect(result.answer).toEqual({
      ok: false,
      code: 'tap_unreachable',
      speech: "Tap 1 didn't answer, so nothing was sent.",
    });
    expect(result.picture).toBeNull();
    expect(result.failure).toMatch(/^Couldn't reach Tap 1/);
  });

  it('says nothing was sent when the tap answers its status with an error', async () => {
    const tap = await start(() => ({ status: 500, body: '' }));
    const result = await showKegState(
      { action: 'keg-state', tap: tap.tap, state: 'empty', date: 'today' },
      context
    );

    expect(result.answer).toEqual({
      ok: false,
      code: 'tap_refused',
      speech: 'Tap 1 answered with an error, so nothing was sent.',
    });
  });

  it("passes on the tap's reason for turning the picture down", async () => {
    const replies = tapReplies();
    const tap = await start((request): Reply =>
      request.method === 'POST'
        ? { status: 500, json: { success: false, message: 'Unable to save the uploaded image' } }
        : replies(request)
    );
    const result = await showKegState(
      { action: 'keg-state', tap: tap.tap, state: 'empty', date: 'today' },
      context
    );

    expect(result.answer).toEqual({
      ok: false,
      code: 'tap_refused',
      speech: 'Tap 1 turned the picture down: Unable to save the uploaded image.',
    });
  });

  it("says the tap may still show it when it doesn't confirm in time", async () => {
    // The deadline passes once the tap has the whole picture, but before it answers.
    const deadline = new AbortController();
    const replies = tapReplies();
    const tap = await start((request) => {
      if (request.method !== 'POST') {
        return replies(request);
      }

      deadline.abort();

      return { hang: true };
    });
    const result = await showKegState(
      { action: 'keg-state', tap: tap.tap, state: 'empty', date: 'today' },
      { ...context, signal: deadline.signal }
    );

    expect(result.answer).toEqual({
      ok: false,
      code: 'timed_out',
      speech: "Tap 1 didn't confirm the picture in time. It may still show it.",
    });
    expect(uploadOf(tap)?.body.length).toBe(80_000);
  });

  it('sends nothing once the deadline has passed', async () => {
    const tap = await start(tapReplies());
    const result = await showKegState(
      { action: 'keg-state', tap: tap.tap, state: 'empty', date: 'today' },
      { ...context, signal: AbortSignal.abort() }
    );

    expect(result.answer).toEqual({
      ok: false,
      code: 'timed_out',
      speech: 'That took too long, so nothing was sent to Tap 1.',
    });
    expect(tap.received).toHaveLength(0);
  });
});
