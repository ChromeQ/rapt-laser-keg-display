import { OUTLINE_THICKNESSES, type OutlineThickness } from './text-lines';

const NAMES: Record<OutlineThickness, string> = {
  thin: 'Thin',
  normal: 'Normal',
  thick: 'Thick',
};

type OutlineThicknessPickerProps = {
  value: OutlineThickness;
  onChange: (thickness: OutlineThickness) => void;
  // With no outline: greyed out, still showing the one kept for when an outline
  // is picked again.
  disabled: boolean;
};

// How thick a line's outline is (outlineWidthFor: in proportion to the letters'
// size).
export const OutlineThicknessPicker = ({
  value,
  onChange,
  disabled,
}: OutlineThicknessPickerProps) => (
  <div className="text-field thickness-field">
    <span>Thickness</span>
    <div className="mode-switch thickness-switch" role="group" aria-label="Outline thickness">
      {OUTLINE_THICKNESSES.map((thickness) => (
        <button
          key={thickness}
          className={value === thickness ? 'active' : ''}
          type="button"
          aria-pressed={value === thickness}
          disabled={disabled}
          title={disabled ? 'Pick an outline first' : `${NAMES[thickness]} outline`}
          onClick={() => onChange(thickness)}
        >
          {NAMES[thickness]}
        </button>
      ))}
    </div>
  </div>
);
