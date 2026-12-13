import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { crashEntriesIn, parseCsv } from './crash-log.ts';

const header = 'time,uptime_s,event,details\n';
const crash =
  '2026-12-10T09:00:38Z,4,crash details,"task loopTask, firmware 4a963c9d, ' +
  'wrote to a bad address 0x00000000 (exception 29), backtrace 0x403773be 0x420037d1"\n';

describe('parseCsv', () => {
  test('splits fields on commas, but not inside quotes', () => {
    assert.deepEqual(parseCsv('a,"b, c",d\n'), [['a', 'b, c', 'd']]);
  });

  test('keeps a quoted newline and a doubled quote in their field', () => {
    assert.deepEqual(parseCsv('a,"one\ntwo ""three"""\nb,c'), [
      ['a', 'one\ntwo "three"'],
      ['b', 'c'],
    ]);
  });

  test('reads Windows line endings and empty fields', () => {
    assert.deepEqual(parseCsv(',4,boot,\r\nx,,y,"z"\r\n'), [
      ['', '4', 'boot', ''],
      ['x', '', 'y', 'z'],
    ]);
  });
});

describe('crashEntriesIn', () => {
  test('reads the build and the backtrace from a crash details entry', () => {
    assert.deepEqual(crashEntriesIn(header + ',4,boot,"crash, firmware 4a963c9d"\n' + crash), [
      {
        time: '2026-12-10T09:00:38Z',
        details:
          'task loopTask, firmware 4a963c9d, wrote to a bad address 0x00000000 (exception 29), ' +
          'backtrace 0x403773be 0x420037d1',
        firmwareId: '4a963c9d',
        // Not the bad address, which comes before the backtrace.
        addresses: ['0x403773be', '0x420037d1'],
      },
    ]);
  });

  test('only takes the event column, not the words anywhere in a line', () => {
    const lookalike = '2026-12-10T09:00:00Z,64800,upload,"a title,crash details,another word"\n';

    assert.deepEqual(crashEntriesIn(header + lookalike), []);
  });

  test('still finds a crash after an entry with a newline in it', () => {
    const multiline = '2026-12-10T08:00:00Z,10,beer saved,"line one\nline two, crash details"\n';

    const entries = crashEntriesIn(header + multiline + crash);

    assert.equal(entries.length, 1);
    assert.equal(entries[0].time, '2026-12-10T09:00:38Z');
  });

  test('an unreadable dump has no build or addresses', () => {
    const unreadable =
      '2026-12-10T09:00:38Z,4,crash details,' +
      'unreadable: the tap stopped while reading them so they were removed\n';

    assert.deepEqual(crashEntriesIn(header + unreadable), [
      {
        time: '2026-12-10T09:00:38Z',
        details: 'unreadable: the tap stopped while reading them so they were removed',
        firmwareId: undefined,
        addresses: [],
      },
    ]);
  });

  test('a crash without a backtrace has no addresses', () => {
    const noBacktrace =
      '2026-12-10T09:00:38Z,4,crash details,"task loopTask, firmware 4a963c9d, ' +
      'read from a bad address 0x00000004 (exception 28), backtrace none"\n';

    assert.deepEqual(crashEntriesIn(header + noBacktrace)[0].addresses, []);
  });
});
