// The body of POST /show, checked field by field and turned into a command for a
// configured tap (docs/plans/2026-12-voice-service.md, API,
// docs/plans/2026-12-library-names.md, Voice service, and
// docs/plans/2026-12-text-lines.md, Voice service). A refusal names the field
// that's wrong and what it takes, never the value it was given.
import { KEG_STATES, type KegState } from '@chromeq/davbar-web/keg-states';

import type { Command } from './commands.ts';
import type { KegDay } from './keg-picture.ts';
import { findTap, type Tap } from './taps.ts';

export type ReadRequest = { ok: true; command: Command } | { ok: false; message: string };

const FIELDS = {
  'keg-state': ['tap', 'action', 'state', 'date'],
  beer: ['tap', 'action', 'source', 'query', 'abv'],
  library: ['tap', 'action', 'query', 'abv'],
  abv: ['tap', 'action', 'abv'],
};
const ACTIONS = Object.keys(FIELDS) as Array<keyof typeof FIELDS>;
const DAYS: KegDay[] = ['today', 'yesterday'];

// A beer's name, once tidied: letters (any language's), digits, spaces, and
// ' & - . as in "Dr. Rudi" or "Hop & Go".
export const MIN_QUERY_LENGTH = 2;
export const MAX_QUERY_LENGTH = 60;
const QUERY = /^[\p{L}\p{N} '&.-]+$/u;

// An ABV as said, read by the command (abv.ts), so one it can't read is said
// back. Home Assistant sends "" when none was said.
export const MAX_ABV_LENGTH = 40;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const refuse = (message: string): ReadRequest => ({ ok: false, message });

// A field's name as a refusal gives it: quoted, escaped, and not too long.
const fieldName = (name: string) =>
  JSON.stringify(name.length > 40 ? `${name.slice(0, 40)}…` : name);

// The beer's name as speech gives it, tidied: curly apostrophes made straight,
// spaces run together, and the punctuation speech-to-text puts at the end, as
// in "Sour Batch Kids." or "sour batch kids?", taken off.
export const tidyQuery = (query: string) =>
  query
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s.,!?;:]+$/u, '');

// Home Assistant sends a slot that reads as a number, such as "1664" or "5.2", as
// a number, so either is taken, as text.
const textOf = (value: unknown) =>
  typeof value === 'string'
    ? value
    : typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : null;

const readQuery = (value: unknown) => {
  const text = textOf(value);

  if (text === null) {
    return null;
  }

  const query = tidyQuery(text);

  return query.length >= MIN_QUERY_LENGTH && query.length <= MAX_QUERY_LENGTH && QUERY.test(query)
    ? query
    : null;
};

// The ABV as said, tidied, "" for none, or null if it isn't text (or a number)
// or is too long.
const readAbvField = (value: unknown) => {
  if (value === undefined) {
    return '';
  }

  const text = textOf(value);

  if (text === null) {
    return null;
  }

  const said = text.replace(/[\p{Cc}\s]+/gu, ' ').trim();

  return said.length <= MAX_ABV_LENGTH ? said : null;
};

// body is the parsed JSON.
export const readShowRequest = (body: unknown, taps: Tap[]): ReadRequest => {
  if (!isObject(body)) {
    return refuse('The body must be a JSON object.');
  }

  const action = ACTIONS.find((each) => each === body.action);

  if (!action) {
    return refuse(`"action" must be ${ACTIONS.slice(0, -1).join(', ')} or ${ACTIONS.at(-1)}.`);
  }

  const unknown = Object.keys(body).find((name) => !FIELDS[action].includes(name));

  if (unknown !== undefined) {
    return refuse(`${fieldName(unknown)} isn't a field that ${action} takes.`);
  }

  const tap = typeof body.tap === 'string' ? findTap(taps, body.tap) : null;

  if (!tap) {
    return refuse(`"tap" must be one of ${taps.map((each) => each.deviceId).join(', ')}.`);
  }

  if (action === 'abv') {
    const abv = readAbvField(body.abv);

    return abv
      ? { ok: true, command: { action, tap, abv } }
      : refuse(
          `"abv" must be the ABV as said, such as 5.2%, in at most ${MAX_ABV_LENGTH} characters.`
        );
  }

  if (action === 'beer' || action === 'library') {
    if (action === 'beer' && body.source !== 'kegland') {
      return refuse('"source" must be kegland.');
    }

    const query = readQuery(body.query);

    if (!query) {
      return refuse(
        `"query" must be ${MIN_QUERY_LENGTH} to ${MAX_QUERY_LENGTH} letters, digits and spaces, ` +
          "with ' & - . allowed."
      );
    }

    const said = readAbvField(body.abv);

    if (said === null) {
      return refuse(
        `"abv" must be the ABV as said, such as 5.2%, in at most ${MAX_ABV_LENGTH} characters, ` +
          'or empty for none.'
      );
    }

    const abv = said === '' ? null : said;

    return action === 'beer'
      ? { ok: true, command: { action, tap, source: 'kegland', query, abv, taps } }
      : { ok: true, command: { action, tap, query, abv, taps } };
  }

  if (!KEG_STATES.includes(body.state as KegState)) {
    return refuse(`"state" must be ${KEG_STATES.join(' or ')}.`);
  }

  if (body.date !== undefined && !DAYS.includes(body.date as KegDay)) {
    return refuse('"date" must be today or yesterday, or left out for today.');
  }

  return {
    ok: true,
    command: {
      action,
      tap,
      state: body.state as KegState,
      date: (body.date as KegDay | undefined) ?? 'today',
    },
  };
};
