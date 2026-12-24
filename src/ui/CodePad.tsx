import { useEffect } from 'react';
import { CODE_LENGTH, isValidCode } from '../game/rules';

interface Props {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  submitLabel: string;
  disabled?: boolean;
  /** Mask digits (for typing the secret). */
  masked?: boolean;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'] as const;

/** Four slots plus an on-screen keypad; digits can't repeat. Physical keys work too. */
export function CodePad({ value, onChange, onSubmit, submitLabel, disabled = false, masked = false }: Props) {
  const ready = isValidCode(value);

  const press = (k: string) => {
    if (disabled) return;
    if (k === 'del') onChange(value.slice(0, -1));
    else if (k === 'ok') { if (ready) onSubmit(); }
    else if (value.length < CODE_LENGTH && !value.includes(k)) onChange(value + k);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('del');
      else if (e.key === 'Enter') press('ok');
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className={`codepad${disabled ? ' disabled' : ''}`}>
      <div className="slots" aria-label={`Entered ${value.length} of ${CODE_LENGTH} digits`} data-testid="slots">
        {Array.from({ length: CODE_LENGTH }, (_, i) => (
          <span key={i} className={`slot${i === value.length ? ' cursor' : ''}${value[i] ? ' filled' : ''}`}>
            {value[i] ? (masked ? '•' : value[i]) : ''}
          </span>
        ))}
      </div>
      <div className="keys">
        {KEYS.map((k) => {
          if (k === 'del') {
            return <button key={k} type="button" className="key fn" onClick={() => press(k)} disabled={disabled || !value} aria-label="Delete digit">⌫</button>;
          }
          if (k === 'ok') {
            return <button key={k} type="button" className="key ok" onClick={() => press(k)} disabled={disabled || !ready}>{submitLabel}</button>;
          }
          return (
            <button key={k} type="button" className="key" onClick={() => press(k)}
              disabled={disabled || value.includes(k) || value.length >= CODE_LENGTH} aria-label={`Digit ${k}`}>
              {k}
            </button>
          );
        })}
      </div>
    </div>
  );
}
