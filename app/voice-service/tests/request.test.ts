import { describe, expect, it } from 'vitest';

import { readShowRequest, tidyQuery } from '../src/request.ts';
import type { Tap } from '../src/taps.ts';

const taps: Tap[] = [1, 2, 3].map((number) => ({
  deviceName: `Tap ${number}`,
  deviceId: `tap${number}`,
  url: `http://davbar-tap${number}.local/`,
}));

const kegState = { tap: 'tap2', action: 'keg-state', state: 'empty' };

const refusalOf = (body: unknown) => {
  const read = readShowRequest(body, taps);

  return read.ok ? null : read.message;
};

describe('a keg-state request', () => {
  it('names a configured tap, and is dated today unless it says yesterday', () => {
    expect(readShowRequest(kegState, taps)).toEqual({
      ok: true,
      command: { action: 'keg-state', tap: taps[1], state: 'empty', date: 'today' },
    });
    expect(readShowRequest({ ...kegState, state: 'ready', date: 'yesterday' }, taps)).toEqual({
      ok: true,
      command: { action: 'keg-state', tap: taps[1], state: 'ready', date: 'yesterday' },
    });
  });

  it.each([[[]], [null], ['tap1'], [1]])('must be a JSON object, not %j', (body) => {
    expect(refusalOf(body)).toBe('The body must be a JSON object.');
  });

  it.each([
    { action: undefined },
    { action: 'beers' },
    { action: 'Keg-State' },
    { action: ['keg-state'] },
  ])('must have an action the service takes, not $action', ({ action }) => {
    expect(refusalOf({ ...kegState, action })).toBe(
      '"action" must be keg-state, beer, library or abv.'
    );
  });

  it('takes no other fields, naming the first it finds', () => {
    expect(refusalOf({ ...kegState, colour: 'red' })).toBe(
      '"colour" isn\'t a field that keg-state takes.'
    );
    // As JSON.parse reads it: a field, where in code it would set the prototype
    expect(
      refusalOf(JSON.parse(`{"__proto__": {"tap": "tap1"}, ${JSON.stringify(kegState).slice(1)}`))
    ).toBe('"__proto__" isn\'t a field that keg-state takes.');
    expect(refusalOf({ ...kegState, ['x'.repeat(100)]: 1 })).toBe(
      `"${'x'.repeat(40)}…" isn't a field that keg-state takes.`
    );
  });

  it.each([undefined, 'tap9', 'Tap 1', 'TAP1', '', 1, null])(
    'must name a configured tap, not %j',
    (tap) => {
      expect(refusalOf({ ...kegState, tap })).toBe('"tap" must be one of tap1, tap2, tap3.');
    }
  );

  it.each([undefined, 'full', 'EMPTY', 'kicked', 0])('must be empty or ready, not %j', (state) => {
    expect(refusalOf({ ...kegState, state })).toBe('"state" must be empty or ready.');
  });

  it.each(['tomorrow', 'Today', '', null, 1])('is today or yesterday, not %j', (date) => {
    expect(refusalOf({ ...kegState, date })).toBe(
      '"date" must be today or yesterday, or left out for today.'
    );
  });

  it('never repeats the value it turned down', () => {
    const marker = 'value-to-look-for';

    for (const field of ['tap', 'action', 'state', 'date']) {
      expect(refusalOf({ ...kegState, [field]: marker })).not.toContain(marker);
    }
  });
});

const beer = { tap: 'tap1', action: 'beer', source: 'kegland', query: 'sour batch kids' };

describe('a beer request', () => {
  it('names a configured tap, KegLand, and the beer', () => {
    expect(readShowRequest(beer, taps)).toEqual({
      ok: true,
      command: {
        action: 'beer',
        tap: taps[0],
        source: 'kegland',
        query: 'sour batch kids',
        abv: null,
        taps,
      },
    });
  });

  it('takes the ABV as said, tidied, or none when empty', () => {
    expect(readShowRequest({ ...beer, abv: ' 5.2\n percent. ' }, taps)).toMatchObject({
      ok: true,
      command: { abv: '5.2 percent.' },
    });
    expect(readShowRequest({ ...beer, abv: '' }, taps)).toMatchObject({
      ok: true,
      command: { abv: null },
    });
    expect(readShowRequest({ ...beer, abv: '  ' }, taps)).toMatchObject({
      ok: true,
      command: { abv: null },
    });
  });

  it('takes an ABV as Home Assistant sends one that reads as a number', () => {
    expect(readShowRequest({ ...beer, abv: 5.2 }, taps)).toMatchObject({
      ok: true,
      command: { abv: '5.2' },
    });
  });

  it.each([null, true, ['5.2'], { abv: 5 }, Number.NaN, 'x'.repeat(41)])(
    'takes an ABV as text, not %j',
    (abv) => {
      expect(refusalOf({ ...beer, abv })).toBe(
        '"abv" must be the ABV as said, such as 5.2%, in at most 40 characters, or empty for none.'
      );
    }
  );

  it('takes the name as speech-to-text writes it, tidied', () => {
    expect(tidyQuery('  Sour Batch Kids. ')).toBe('Sour Batch Kids');
    expect(tidyQuery('sour batch kids?!')).toBe('sour batch kids');
    expect(tidyQuery('Dr. Rudi')).toBe('Dr. Rudi');
    expect(tidyQuery('Pirate’s   Life')).toBe("Pirate's Life");
    expect(readShowRequest({ ...beer, query: 'Märzen 2 & Hop-Go…' }, taps)).toMatchObject({
      ok: false,
    });
    expect(readShowRequest({ ...beer, query: 'Märzen 2 & Hop-Go.' }, taps)).toMatchObject({
      ok: true,
      command: { query: 'Märzen 2 & Hop-Go' },
    });
  });

  it.each([
    '',
    'x',
    ' x. ',
    'x'.repeat(61),
    'beer; rm -rf',
    '<script>',
    'a/b',
    'what?is',
    1,
    null,
    true,
  ])("needs 2 to 60 letters, digits, spaces and ' & - ., not %j", (query) => {
    expect(refusalOf({ ...beer, query })).toBe(
      '"query" must be 2 to 60 letters, digits and spaces, with \' & - . allowed.'
    );
  });

  it('takes a name that Home Assistant sends as a number', () => {
    expect(readShowRequest({ ...beer, query: 1664 }, taps)).toMatchObject({
      ok: true,
      command: { query: '1664' },
    });
  });

  it('takes 60 characters, once tidied', () => {
    expect(readShowRequest({ ...beer, query: `${'x'.repeat(60)}. ` }, taps)).toMatchObject({
      ok: true,
    });
  });

  it('is from KegLand only', () => {
    for (const source of [undefined, 'KegLand', 'library', 'https://kegland.com.au/']) {
      expect(refusalOf({ ...beer, source })).toBe('"source" must be kegland.');
    }
  });

  it("takes no keg state's fields", () => {
    expect(refusalOf({ ...beer, state: 'empty' })).toBe('"state" isn\'t a field that beer takes.');
  });

  it('never repeats the value it turned down', () => {
    const marker = 'value-to-look-for';

    for (const field of ['tap', 'source', 'query']) {
      expect(refusalOf({ ...beer, [field]: `<${marker}>` })).not.toContain(marker);
    }
  });
});

const library = { tap: 'tap2', action: 'library', query: 'Berlin Lager.' };

describe('a library request', () => {
  it('names a configured tap and the beer, and searches every tap', () => {
    expect(readShowRequest(library, taps)).toEqual({
      ok: true,
      command: { action: 'library', tap: taps[1], query: 'Berlin Lager', abv: null, taps },
    });
    expect(readShowRequest({ ...library, abv: 'four and a half' }, taps)).toMatchObject({
      ok: true,
      command: { abv: 'four and a half' },
    });
  });

  it("takes a name by the beer request's rules", () => {
    for (const query of ['x', 'beer; rm -rf', 'x'.repeat(61), null]) {
      expect(refusalOf({ ...library, query })).toBe(
        '"query" must be 2 to 60 letters, digits and spaces, with \' & - . allowed.'
      );
    }
  });

  it("takes no source or keg state's fields", () => {
    expect(refusalOf({ ...library, source: 'kegland' })).toBe(
      '"source" isn\'t a field that library takes.'
    );
    expect(refusalOf({ ...library, date: 'today' })).toBe(
      '"date" isn\'t a field that library takes.'
    );
  });

  it('never repeats the value it turned down', () => {
    const marker = 'value-to-look-for';

    for (const field of ['tap', 'query']) {
      expect(refusalOf({ ...library, [field]: `<${marker}>` })).not.toContain(marker);
    }
  });
});

const abv = { tap: 'tap3', action: 'abv', abv: '5.2%' };

describe('an ABV request', () => {
  it('names a configured tap and the ABV as said', () => {
    expect(readShowRequest(abv, taps)).toEqual({
      ok: true,
      command: { action: 'abv', tap: taps[2], abv: '5.2%' },
    });
  });

  it('takes the ABV as Home Assistant sends one that reads as a number', () => {
    expect(readShowRequest({ ...abv, abv: 5 }, taps)).toMatchObject({
      ok: true,
      command: { abv: '5' },
    });
  });

  it.each([undefined, '', ' ', null, 'x'.repeat(41)])('needs the ABV, not %j', (said) => {
    expect(refusalOf({ ...abv, abv: said })).toBe(
      '"abv" must be the ABV as said, such as 5.2%, in at most 40 characters.'
    );
  });

  it("takes no beer's fields", () => {
    expect(refusalOf({ ...abv, query: 'berlin lager' })).toBe(
      '"query" isn\'t a field that abv takes.'
    );
  });

  it('is not for a keg state', () => {
    expect(refusalOf({ ...kegState, abv: '5.2' })).toBe(
      '"abv" isn\'t a field that keg-state takes.'
    );
  });
});
