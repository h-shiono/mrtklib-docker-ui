import { useState } from 'react';
import { NumberInput, type NumberInputProps } from '@mantine/core';

interface OptionalNumberInputProps
  extends Omit<NumberInputProps, 'value' | 'defaultValue' | 'onChange'> {
  value: number | null;
  onChange: (value: number | null) => void;
}

/**
 * NumberInput for a config field that may be unset, where unset is not 0.
 *
 * Unlike ConfigNumberInput, an empty field is a value: null, and the key is
 * left out of the TOML. A partial entry ('-', '1.') stays a local draft.
 */
export function OptionalNumberInput({ value, onChange, onBlur, ...props }: OptionalNumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <NumberInput
      {...props}
      value={draft ?? value ?? ''}
      onChange={(v) => {
        if (typeof v === 'number') {
          setDraft(null);
          onChange(v);
          return;
        }
        if (v.trim() === '') {
          setDraft(null);
          onChange(null);
          return;
        }
        setDraft(v);
        // '1.' and '1.50' are complete numbers Mantine reports as strings
        const n = Number(v);
        if (Number.isFinite(n)) onChange(n);
      }}
      onBlur={(e) => {
        setDraft(null);
        onBlur?.(e);
      }}
    />
  );
}
