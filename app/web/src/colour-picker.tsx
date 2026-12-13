import { Pipette } from 'lucide-react';
import type { ReactNode } from 'react';

// The screen's own 6 colours. These come out clean on the screen, while any
// other colour is mixed from dots of these.
export const SCREEN_COLOURS = [
  { name: 'White', hex: '#ffffff' },
  { name: 'Black', hex: '#000000' },
  { name: 'Yellow', hex: '#ffff00' },
  { name: 'Red', hex: '#ff0000' },
  { name: 'Blue', hex: '#0000ff' },
  { name: 'Green', hex: '#00ff00' },
];

// Chrome's eyedropper picks a colour from anywhere on the screen. Only desktop
// Chrome and Edge have it, so it's looked up rather than assumed.
type EyeDropperConstructor = new () => { open: () => Promise<{ sRGBHex: string }> };

const EyeDropper = (window as unknown as { EyeDropper?: EyeDropperConstructor }).EyeDropper;

// A line's Auto, as its colour picker gives it.
export const AUTO_COLOUR = 'auto';

type ColourPickerProps = {
  label: string;
  // Given when there's a picture to take a colour from. Without Chrome's
  // eyedropper, the button turns picking from the picture on and off instead.
  pickingFromImage?: boolean;
  onPickFromImage?: (picking: boolean) => void;
  // For a line of text: Auto after None, AUTO_COLOUR as the value, with this as
  // what it does.
  autoTitle?: string;
  // More buttons at the end of the row.
  children?: ReactNode;
} & (
  | { value: string; onChange: (colour: string) => void; allowNone?: false }
  // An outline, say: None first, as null.
  | { value: string | null; onChange: (colour: string | null) => void; allowNone: true }
);

// None and Auto first when they're allowed, a colour input, the screen's colours
// as swatches and an eyedropper button.
export const ColourPicker = (props: ColourPickerProps) => {
  const {
    label,
    value,
    onChange,
    pickingFromImage = false,
    onPickFromImage,
    autoTitle,
    children,
  } = props;
  const pick = async () => {
    if (pickingFromImage || !EyeDropper) {
      onPickFromImage?.(!pickingFromImage);
      return;
    }

    try {
      const result = await new EyeDropper().open();
      onChange(result.sRGBHex);
    } catch (error) {
      // Escape cancels it: keep the colour. Any other failure means the
      // eyedropper can't work here, so pick from the image instead.
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        onPickFromImage?.(true);
      }
    }
  };

  const eyedropperTitle = EyeDropper
    ? 'Pick a colour from anywhere on the screen'
    : 'Take a colour from the picture';

  return (
    <div className="colour-picker" role="group" aria-label={label}>
      <span className="colour-picker-label">{label}</span>
      <div className="colour-picker-row">
        {props.allowNone && (
          <button
            className="colour-swatch no-colour-swatch"
            type="button"
            aria-label={`No ${label.toLowerCase()}`}
            aria-pressed={value === null}
            title={`No ${label.toLowerCase()}`}
            onClick={() => props.onChange(null)}
          />
        )}
        {autoTitle && (
          <button
            className="colour-swatch auto-colour-swatch"
            type="button"
            aria-label={`Auto ${label.toLowerCase()}`}
            aria-pressed={value === AUTO_COLOUR}
            title={autoTitle}
            onClick={() => onChange(AUTO_COLOUR)}
          >
            <span aria-hidden="true">A</span>
          </button>
        )}
        <input
          className={
            value?.startsWith('#') &&
            !SCREEN_COLOURS.some((colour) => colour.hex === value.toLowerCase())
              ? 'is-chosen'
              : ''
          }
          type="color"
          aria-label={`${label}, any colour`}
          title="Any colour, mixed from the screen's six in dots"
          value={value?.startsWith('#') ? value : '#ffffff'}
          onChange={(event) => onChange(event.target.value)}
        />
        {SCREEN_COLOURS.map((colour) => (
          <button
            key={colour.hex}
            className="colour-swatch"
            type="button"
            style={{ background: colour.hex }}
            aria-label={`${colour.name}, clean on the screen`}
            aria-pressed={value?.toLowerCase() === colour.hex}
            title={`${colour.name}, clean on the screen`}
            onClick={() => onChange(colour.hex)}
          />
        ))}
        {(EyeDropper || onPickFromImage) && (
          <button
            className="eyedropper-button"
            type="button"
            aria-label={eyedropperTitle}
            aria-pressed={onPickFromImage ? pickingFromImage : undefined}
            title={eyedropperTitle}
            onClick={() => void pick()}
          >
            <Pipette size={16} aria-hidden="true" />
          </button>
        )}
        {children}
      </div>
    </div>
  );
};
