import { useState } from 'react';
import { Group, PasswordInput, Stack, TextInput } from '@mantine/core';
import type { StreamType } from '../../types/streamConfig';
import {
  composeNtripPath,
  ntripFieldVisibility,
  parseNtripPath,
  type NtripFields,
} from '../../utils/ntripPath';
import { FONT_SIZE, MONO } from '../../utils/typography';

interface NtripPathFieldsProps {
  type: StreamType;
  /** The canonical path string (everything after `type://`). */
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

const fieldStyles = {
  label: { fontSize: FONT_SIZE.label },
  input: { fontFamily: MONO },
} as const;

/**
 * Structured editor for an NTRIP stream path. The canonical model stays a
 * single `path` string: this parses it into fields on external changes and
 * composes it back on edit, so presets, the raw command and TOML round-trip
 * are untouched. The password uses a real reveal toggle rather than the
 * focus-to-unmask behaviour of the single-field MaskedPathInput.
 */
export function NtripPathFields({ type, value, onChange, disabled }: NtripPathFieldsProps) {
  const [fields, setFields] = useState<NtripFields>(() => parseNtripPath(value));
  // `seededFrom` holds the string the current fields were parsed from. An
  // external change (type switch, preset load, raw-command edit) arrives as a
  // `value` that differs from it and re-seeds the fields; our own edits keep
  // `seededFrom` in step with what we emit, so typing holds its field state
  // instead of reflowing through parse (e.g. a half-typed host with a '/').
  // Adjusting state during render on a prop change is React's recommended
  // alternative to a setState effect (https://react.dev/learn/you-might-not-need-an-effect).
  const [seededFrom, setSeededFrom] = useState(value);
  if (value !== seededFrom) {
    setSeededFrom(value);
    setFields(parseNtripPath(value));
  }

  const update = (patch: Partial<NtripFields>) => {
    const next = { ...fields, ...patch };
    const composed = composeNtripPath(next);
    setFields(next);
    setSeededFrom(composed); // our own edit — do not re-seed from it on the next render
    onChange(composed);
  };

  const { user: showUser, host: showHost } = ntripFieldVisibility(type);

  return (
    <Stack gap={6}>
      <Group gap={8} wrap="nowrap" align="flex-end">
        {showHost && (
          <TextInput
            label="Host"
            placeholder="caster.example"
            value={fields.host}
            onChange={(e) => update({ host: e.currentTarget.value })}
            disabled={disabled}
            style={{ flex: 1, minWidth: 0 }}
            styles={fieldStyles}
          />
        )}
        <TextInput
          label="Port"
          placeholder="2101"
          inputMode="numeric"
          value={fields.port}
          onChange={(e) => update({ port: e.currentTarget.value.replace(/[^0-9]/g, '') })}
          disabled={disabled}
          style={{ width: showHost ? 90 : undefined, flex: showHost ? undefined : 1, flexShrink: 0 }}
          styles={fieldStyles}
        />
      </Group>

      <TextInput
        label="Mountpoint"
        placeholder="MOUNT"
        value={fields.mount}
        onChange={(e) => update({ mount: e.currentTarget.value })}
        disabled={disabled}
        styles={fieldStyles}
      />

      <Group gap={8} wrap="nowrap" align="flex-end">
        {showUser && (
          <TextInput
            label="User"
            placeholder="user"
            value={fields.user}
            onChange={(e) => update({ user: e.currentTarget.value })}
            disabled={disabled}
            style={{ flex: 1, minWidth: 0 }}
            styles={fieldStyles}
          />
        )}
        <PasswordInput
          label="Password"
          placeholder="password"
          value={fields.password}
          onChange={(e) => update({ password: e.currentTarget.value })}
          disabled={disabled}
          style={{ flex: 1, minWidth: 0 }}
          styles={fieldStyles}
        />
      </Group>
    </Stack>
  );
}
