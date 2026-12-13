import { describe, expect, it } from 'vitest';

import {
  MAX_SOURCE_BYTES,
  readPictureSource,
  sourceText,
  type PictureSource,
} from './picture-source';
import { keptLines, type TextLine } from './text-lines';

const keg: PictureSource = {
  kind: 'keg',
  state: 'empty',
  line: 'Gone too soon',
  date: '2026-11-13T09:00:00.000Z',
};

const line = (changes: Partial<TextLine> = {}): TextLine => ({
  text: 'Back soon',
  align: 'centre',
  y: 0.5,
  size: 64,
  font: 'Gelasio',
  bold: false,
  colour: 'black',
  outline: '#ffd400',
  thickness: 'thick',
  ...changes,
});

const text: PictureSource = {
  kind: 'text',
  background: { style: 'linear', colour: '#ffffff', endColour: '#ffd400' },
  lines: [line(), line({ text: 'Gone fishing', y: 0.75, font: 'Permanent Marker', size: 36 })],
};

const beer: PictureSource = { kind: 'beer', id: '0a1b2c3d' };

describe('how the page drew a picture', () => {
  it('comes back from the tap as it was sent', () => {
    for (const source of [keg, text, beer]) {
      expect(readPictureSource(sourceText(source))).toEqual(source);
    }
  });

  it('has lines with no image on a solid colour or a gradient, never the image blurred', () => {
    for (const style of ['solid', 'radial'] as const) {
      const source = { ...text, background: { ...text.background, style } };

      expect(readPictureSource(sourceText(source))).toEqual(source);
    }

    expect(
      readPictureSource(sourceText({ ...text, background: { ...text.background, style: 'blur' } }))
    ).toBeNull();
  });

  it('keeps about 12 lines, and is left off past what the tap keeps', () => {
    const lines = (count: number) =>
      keptLines(
        Array.from({ length: count }, (_, index) =>
          line({ text: `Line ${index + 1} of the board`, y: index / count })
        )
      );

    expect(sourceText({ ...text, lines: lines(12) })).not.toBeNull();
    expect(sourceText({ ...text, lines: lines(16) })).toBeNull();
    expect(MAX_SOURCE_BYTES).toBe(2048);
  });

  it('leaves out a line that breaks the rules, and is nothing with none left', () => {
    const broken = { ...line(), size: 500 };

    expect(readPictureSource(JSON.stringify({ ...text, lines: [broken, line()] }))).toEqual({
      ...text,
      lines: [line()],
    });
    expect(readPictureSource(JSON.stringify({ ...text, lines: [broken] }))).toBeNull();
    expect(readPictureSource(JSON.stringify({ ...text, lines: [] }))).toBeNull();
  });

  it('is nothing for text from before, written in one box', () => {
    expect(
      readPictureSource(
        JSON.stringify({
          kind: 'text',
          text: 'Back soon',
          font: 'Georgia',
          size: 64,
          colour: '#000000',
          outline: null,
          thickness: 'normal',
          background: { style: 'solid', colour: '#ffffff', endColour: '#000000' },
        })
      )
    ).toBeNull();
  });

  it("is nothing when there's none, or it can't be read", () => {
    const changed = (changes: Record<string, unknown>) =>
      readPictureSource(JSON.stringify({ ...text, ...changes }));

    expect(readPictureSource(null)).toBeNull();
    expect(readPictureSource('not JSON')).toBeNull();
    expect(readPictureSource(JSON.stringify({ kind: 'beer' }))).toBeNull();
    expect(readPictureSource(JSON.stringify({ kind: 'beer', id: '0A1B2C3D' }))).toBeNull();
    expect(readPictureSource(JSON.stringify({ kind: 'beer', id: '0a1b2c3' }))).toBeNull();
    expect(readPictureSource(JSON.stringify({ kind: 'beer', id: 12345678 }))).toBeNull();
    expect(readPictureSource(JSON.stringify({ kind: 'photo' }))).toBeNull();
    expect(readPictureSource(JSON.stringify({ ...keg, state: 'kicked' }))).toBeNull();
    expect(readPictureSource(JSON.stringify({ ...keg, date: 'Thursday' }))).toBeNull();
    expect(changed({ lines: 'Back soon' })).toBeNull();
    expect(changed({ lines: undefined })).toBeNull();
    expect(changed({ background: undefined })).toBeNull();
    expect(
      changed({ background: { style: 'tartan', colour: '#ffffff', endColour: '#000000' } })
    ).toBeNull();
    expect(
      changed({ background: { style: 'solid', colour: 'white', endColour: '#000000' } })
    ).toBeNull();
  });
});
