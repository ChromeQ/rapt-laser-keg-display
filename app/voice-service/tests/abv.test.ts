import { describe, expect, it } from 'vitest';

import { readAbv } from '../src/abv.ts';

describe('an ABV as said', () => {
  it.each<[string, number]>([
    ['5.2%', 5.2],
    ['5.2 %', 5.2],
    ['5.2 percent', 5.2],
    ['5.2 per cent.', 5.2],
    ['5.2', 5.2],
    ['5,2', 5.2],
    ['5', 5],
    ['0.5%', 0.5],
    ['.5', 0.5],
    ['12', 12],
    ['20%', 20],
    ['0', 0],
    ['5.2% ABV', 5.2],
    ['5.2 A.B.V.', 5.2],
    ['5.2 a b v', 5.2],
    ['5.2 percent alcohol', 5.2],
    ['5.2% alc', 5.2],
    ['5.2% alcohol by volume.', 5.2],
    ['5 point 2', 5.2],
    ['5 point 25', 5.3],
    ['five point two percent', 5.2],
    ['Five point two.', 5.2],
    ['five-point-two', 5.2],
    ['five point oh', 5],
    ['four point two five', 4.3],
    ['nineteen point nine', 19.9],
    ['four and a half', 4.5],
    ['4 and a half percent', 4.5],
    ['six and a quarter', 6.3],
    ['three and three quarters', 3.8],
    ['twelve', 12],
    ['twenty', 20],
    ['  4.8 %  ', 4.8],
    ['5.24', 5.2],
    ['5.25', 5.3],
  ])('reads %j as %d', (said, abv) => {
    expect(readAbv(said)).toBe(abv);
  });

  it.each([
    '',
    '%',
    'ABV',
    'fifty-two',
    '52%',
    '20.1',
    'twenty five',
    'twenty point five',
    '-5',
    'five two',
    'point five',
    'five point',
    'five point twelve',
    '5.2.3',
    '5 and a bit',
    'strong',
    'Infinity',
    '1e1',
    '0x5',
  ])("can't read %j", (said) => {
    expect(readAbv(said)).toBeNull();
  });
});
