import { Tex } from './Tex';
import { formatPlain } from '../physics/format';

interface NumberFieldProps {
  label: string;
  symbol: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  step: number;
  decimals: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}

export function NumberField({ label, symbol, value, unit, min, max, step, decimals, disabled, onChange }: NumberFieldProps) {
  const shown = disabled ? 0 : value;
  return (
    <label className={disabled ? 'field is-disabled' : 'field'}>
      <span className="field-top">
        <span className="field-name">
          <Tex math={symbol} /> <em>{label}</em>
        </span>
        <span className="field-readout">
          {formatPlain(shown, decimals)} {unit}
        </span>
      </span>
      <span className="field-control">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={Math.min(max, Math.max(min, shown))}
          disabled={disabled}
          aria-label={label}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={Number.isFinite(shown) ? shown : 0}
          disabled={disabled}
          aria-label={`${label} value`}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (Number.isFinite(next)) onChange(next);
          }}
        />
      </span>
    </label>
  );
}
