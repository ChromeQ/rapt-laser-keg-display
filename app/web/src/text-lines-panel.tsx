import { AlignCenter, AlignLeft, AlignRight, Bold, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { ColourPicker } from './colour-picker';
import { OutlineThicknessPicker } from './outline-thickness';
import {
  abvLine,
  abvLineIndex,
  abvLineY,
  hasBold,
  LINE_FONTS,
  LINE_Y_STEP,
  linePaint,
  linesInOrder,
  lineTextProblem,
  MAX_LINE_CHARACTERS,
  MAX_LINE_SIZE,
  MIN_LINE_SIZE,
  newTextLine,
  paintHex,
  sliderLineY,
  type LineAlign,
  type LineFont,
  type LinePaint,
  type TextLine,
} from './text-lines';

const ALIGNS: { align: LineAlign; label: string; Icon: typeof AlignLeft }[] = [
  { align: 'left', label: 'Left', Icon: AlignLeft },
  { align: 'centre', label: 'Centre', Icon: AlignCenter },
  { align: 'right', label: 'Right', Icon: AlignRight },
];

// What Auto does, for the letters and for an outline (lineColours).
const autoTitle = (outline: boolean) =>
  outline
    ? 'Auto: white on a light picture, black on a dark one'
    : 'Auto: black on a light picture, white on a dark one';

// A line's colour as its colour picker shows it: Auto, or #rrggbb.
const shownPaint = (paint: LinePaint) => (paint === 'auto' ? paint : paintHex(paint));

// Which of the open line's colours the next click on the picture takes, without
// Chrome's eyedropper.
export type LinePart = 'colour' | 'outline';

type TextLinesPanelProps = {
  lines: TextLine[];
  onChange: (lines: TextLine[]) => void;
  // The line whose settings show, also outlined in Compose, or null.
  open: number | null;
  onOpen: (index: number | null) => void;
  // Set when the lines are too much to keep with the beer (MAX_LINES_BYTES).
  tooMuch: boolean;
  // The layout the lines are placed for: a tap with no laser's whole screen.
  wholeScreen: boolean;
  // No image: the lines are the picture, and a new one goes in the middle.
  onlyText: boolean;
  // A line was let go after moving it: the lines go back in order, top to
  // bottom, keeping the same one open (settleLines).
  onSettle: () => void;
  // The open line's colour being taken from the picture, if any.
  picking: LinePart | null;
  onPick: (part: LinePart | null) => void;
};

// The lines of text over the picture, or with no image, the picture's words
// (docs/web-app.md, Lines): each line as a text field, with its settings under
// the one that's open.
export const TextLinesPanel = ({
  lines,
  onChange,
  open,
  onOpen,
  tooMuch,
  wholeScreen,
  onlyText,
  onSettle,
  picking,
  onPick,
}: TextLinesPanelProps) => {
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  // A line just added, to put the cursor in once it's drawn, and for the ABV
  // line, which part to select: its number.
  const focusNext = useRef<{ index: number; select?: [number, number] } | null>(null);
  // The open line's Up–down slider, and whether to put the focus back in it once
  // the lines are back in order: they're listed by index, so the open line's
  // settings are drawn again under its new place.
  const ySlider = useRef<HTMLInputElement | null>(null);
  const refocusY = useRef(false);
  // Whether it's being dragged, when it snaps to the top, middle and bottom.
  const dragging = useRef(false);

  useEffect(() => {
    const next = focusNext.current;
    const input = next ? inputs.current[next.index] : null;

    if (next && input) {
      input.focus();

      if (next.select) {
        input.setSelectionRange(...next.select);
      }

      focusNext.current = null;
    }

    if (refocusY.current) {
      refocusY.current = false;
      ySlider.current?.focus();
    }
  });

  // Dragging the Up–down slider, until it's let go, wherever the pointer is
  // then.
  const settleOnRelease = () => {
    dragging.current = true;

    const release = () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      dragging.current = false;
      onSettle();
    };

    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
  };

  const change = (index: number, changes: Partial<TextLine>) =>
    onChange(lines.map((line, each) => (each === index ? { ...line, ...changes } : line)));

  const pickProps = (part: LinePart) => ({
    pickingFromImage: picking === part,
    onPickFromImage: (on: boolean) => onPick(on ? part : null),
  });

  // A new line goes in its place, top to bottom.
  const add = (line: TextLine, select?: [number, number]) => {
    const next = linesInOrder([...lines, line]);
    const index = next.indexOf(line);

    focusNext.current = { index, select };
    onChange(next);
    onOpen(index);
  };

  const addAbv = () => {
    const index = abvLineIndex(lines);

    // One ABV line is enough: its number is selected to change.
    if (index >= 0) {
      const number = /\d+(?:[.,]\d+)?/.exec(lines[index]!.text);
      focusNext.current = {
        index,
        select: number ? [number.index, number.index + number[0].length] : undefined,
      };
      onOpen(index);
      return;
    }

    add({ ...abvLine(5), y: abvLineY(lines, wholeScreen) }, [0, 3]);
  };

  const remove = (index: number) => {
    onChange(lines.filter((_, each) => each !== index));
    onOpen(open === null || open < index ? open : open === index ? null : open - 1);
  };

  return (
    <div className="text-lines">
      <div className="text-lines-heading">
        <span>Lines</span>
        <button
          className="library-button"
          type="button"
          onClick={() => add(newTextLine(lines, onlyText))}
        >
          <Plus size={16} aria-hidden="true" />
          Add a line
        </button>
        <button className="library-button" type="button" onClick={addAbv}>
          <Plus size={16} aria-hidden="true" />
          Add ABV
        </button>
      </div>

      {lines.map((line, index) => {
        const problem = lineTextProblem(line.text, line.font);
        const isOpen = open === index;

        return (
          <div key={index} className={`text-line ${isOpen ? 'is-open' : ''}`}>
            <div className="text-line-row">
              <input
                ref={(input) => {
                  inputs.current[index] = input;
                }}
                type="text"
                aria-label={`Line ${index + 1}`}
                value={line.text}
                maxLength={MAX_LINE_CHARACTERS}
                placeholder="Write a line, such as the beer's name"
                spellCheck
                style={{ fontFamily: `"${line.font}"`, fontWeight: line.bold ? 700 : 400 }}
                onFocus={() => onOpen(index)}
                onChange={(event) => change(index, { text: event.target.value })}
              />
              <button
                className="eyedropper-button"
                type="button"
                aria-label={`Delete line ${index + 1}`}
                title="Delete this line"
                onClick={() => remove(index)}
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </div>
            {problem && (line.text !== '' || !isOpen) && (
              <p className="message error-message" role="alert">
                {problem}
              </p>
            )}
            {isOpen && (
              <div className="text-line-settings">
                <div className="fit-row">
                  <div className="mode-switch" role="group" aria-label="Across">
                    {ALIGNS.map(({ align, label, Icon }) => (
                      <button
                        key={align}
                        className={line.align === align ? 'active' : ''}
                        type="button"
                        aria-label={label}
                        aria-pressed={line.align === align}
                        title={label}
                        onClick={() => change(index, { align })}
                      >
                        <Icon size={16} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                  <label className="text-field zoom-field">
                    <span>Up–down</span>
                    <input
                      ref={ySlider}
                      type="range"
                      min={0}
                      max={1}
                      step={LINE_Y_STEP}
                      value={line.y}
                      list="line-y-marks"
                      onChange={(event) =>
                        change(index, {
                          y: sliderLineY(Number(event.target.value), dragging.current),
                        })
                      }
                      onPointerDown={settleOnRelease}
                      onKeyUp={() => {
                        // Only when the line has passed another, so the focus
                        // goes back only once it's drawn again.
                        if (linesInOrder(lines).some((each, at) => each !== lines[at])) {
                          refocusY.current = true;
                          onSettle();
                        }
                      }}
                    />
                  </label>
                </div>
                <div className="fit-row">
                  <label className="text-field zoom-field">
                    <span>Size</span>
                    <input
                      type="range"
                      min={MIN_LINE_SIZE}
                      max={MAX_LINE_SIZE}
                      step={1}
                      value={line.size}
                      onChange={(event) => change(index, { size: Number(event.target.value) })}
                    />
                    <span className="line-size">{line.size}px</span>
                  </label>
                </div>
                <div className="fit-row">
                  <label className="text-field line-font-field">
                    <span>Font</span>
                    <select
                      value={line.font}
                      onChange={(event) => change(index, { font: event.target.value as LineFont })}
                    >
                      {LINE_FONTS.map((font) => (
                        <option key={font} value={font}>
                          {font}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="mode-switch">
                    <button
                      className={line.bold && hasBold(line.font) ? 'active' : ''}
                      type="button"
                      aria-label="Bold"
                      aria-pressed={line.bold && hasBold(line.font)}
                      title={hasBold(line.font) ? 'Bold' : `${line.font} has one weight`}
                      disabled={!hasBold(line.font)}
                      onClick={() => change(index, { bold: !line.bold })}
                    >
                      <Bold size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <ColourPicker
                  label="Colour"
                  autoTitle={autoTitle(false)}
                  value={shownPaint(line.colour)}
                  onChange={(colour) => change(index, { colour: linePaint(colour) ?? line.colour })}
                  {...pickProps('colour')}
                />
                <ColourPicker
                  label="Outline"
                  allowNone
                  autoTitle={autoTitle(true)}
                  value={line.outline && shownPaint(line.outline)}
                  onChange={(outline) =>
                    change(index, {
                      outline: outline === null ? null : (linePaint(outline) ?? line.outline),
                    })
                  }
                  {...pickProps('outline')}
                />
                <OutlineThicknessPicker
                  value={line.thickness}
                  disabled={line.outline === null}
                  onChange={(thickness) => change(index, { thickness })}
                />
              </div>
            )}
          </div>
        );
      })}

      <datalist id="line-y-marks">
        <option value={0} />
        <option value={0.5} />
        <option value={1} />
      </datalist>

      {lines.length > 0 && (
        <p className="fit-hint">
          Drag a line on the picture to move it up or down. The screen's six colours come out clean;
          any other is mixed from them in dots, which can break up thin letters.
        </p>
      )}
      {tooMuch && (
        <p className="message error-message" role="alert">
          That's more text than a tap keeps with a picture. Delete a line.
        </p>
      )}
    </div>
  );
};
