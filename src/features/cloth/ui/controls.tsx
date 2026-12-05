import type { ReactNode } from 'react';

export function Panel({ title, icon, action, children, className = '' }: {
  title: string;
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={'panel cloth-panel ' + className} aria-labelledby={undefined}>
      <div className="section-heading">
        <h2>{icon}{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function RangeRow({ label, value, min, max, step = 1, unit = '', display, onChange, disabled, ariaLabel }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  display?: string;
  onChange: (value: number) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <label className={'range-field cloth-range' + (disabled ? ' is-disabled' : '')}>
      <span>{label}</span>
      <output>{display ?? `${value}${unit}`}</output>
      <input
        type="range"
        aria-label={ariaLabel ?? label}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={event => onChange(Number(event.target.value))}
      />
    </label>
  );
}

export function Segmented<T extends string>({ options, value, onChange, ariaLabel }: {
  options: { value: T; label: string; hint?: string }[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={ariaLabel}>
      {options.map(opt => (
        <button
          key={opt.value}
          type="button"
          className="segmented-btn"
          aria-pressed={value === opt.value}
          onClick={() => onChange(opt.value)}
          title={opt.hint}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function ToggleRow({ checked, onChange, label, hint }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="toggle-row" title={hint}>
      <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  );
}
