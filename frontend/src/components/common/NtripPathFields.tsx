import { useState, type ClipboardEvent } from 'react';
import { ActionIcon, PasswordInput, Stack, TextInput } from '@mantine/core';
import { IconListSearch } from '@tabler/icons-react';
import type { StreamType } from '../../types/streamConfig';
import {
  composeNtripPath,
  ntripFieldVisibility,
  parseNtripPath,
  type NtripFields,
} from '../../utils/ntripPath';
import { MASKED_PASSWORD } from '../../utils/maskPath';
import { MONO } from '../../utils/typography';
import { FormRow } from './FormRow';
import { NtripBrowserModal } from './NtripBrowserModal';

interface NtripPathFieldsProps {
  type: StreamType;
  /** The canonical path string (everything after `type://`). */
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

const inputStyles = { input: { fontFamily: MONO } } as const;

/** What `mrtk` uses when the path has no port. */
const DEFAULT_PORT = 2101;

/** A leading stream scheme on a pasted path: ntrip:// , ntrips:// , ntripc:// */
const NTRIP_SCHEME = /^ntrip[sc]?:\/\//i;

/**
 * Structured editor for an NTRIP stream path. The canonical model stays a
 * single `path` string: this parses it into fields on external changes and
 * composes it back on edit, so presets, the raw command and TOML round-trip
 * are untouched. Fields use the shared `FormRow` (label-left) so they line up
 * with the rest of the builder, and the password uses a real reveal toggle
 * rather than the focus-to-unmask behaviour of the single-field MaskedPathInput.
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

  const [browsing, setBrowsing] = useState(false);
  const { user: showUser, host: showHost } = ntripFieldVisibility(type);

  // Pasting a whole path into Host splits it across the fields, so a pasted
  // password does not stay in plain text in the Host box (MaskedPathInput used
  // to mask it). The text is trimmed and a leading stream scheme is dropped
  // (paths are shown as `ntrip://…`). We skip the normal paste only when the
  // paste is a whole path to split, or a scheme was removed; a bare host
  // fragment (only whitespace trimmed) falls through so it inserts at the
  // cursor instead of replacing the whole field.
  const handleHostPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').trim();
    const text = pasted.replace(NTRIP_SCHEME, '');
    const parsed = parseNtripPath(text);
    const hasCredentials = text.includes('@');
    const compound = parsed.port || parsed.mount || hasCredentials;
    if (!compound && text === pasted) return;
    e.preventDefault();
    // Only overwrite the fields the paste carries, so `host:port` keeps an
    // existing user / password / mountpoint. Credentials go together: a paste
    // with an '@' replaces both, also with an empty one, or the old password
    // would go to the new caster. A field this type hides is left.
    const patch: Partial<NtripFields> = {};
    if (parsed.host) patch.host = parsed.host;
    if (parsed.port) patch.port = parsed.port;
    if (parsed.mount) patch.mount = parsed.mount;
    if (hasCredentials) {
      patch.password = parsed.password;
      if (showUser) patch.user = parsed.user;
    }
    update(patch);
  };

  // A restored `***` password shows as an empty field asking for a re-entry,
  // not as dots that look saved. `***` stays in `fields.password` (and so in
  // the composed path) until the user types a real one, so App.tsx's
  // `needsPassword` guard still blocks Start — even if another field is
  // edited first. Typing replaces the mask, since the field shows empty.
  const passwordMasked = fields.password === MASKED_PASSWORD;

  return (
    <Stack gap={6}>
      {showHost && (
        <FormRow label="Host">
          <TextInput
            placeholder="caster.example"
            value={fields.host}
            onChange={(e) => update({ host: e.currentTarget.value })}
            onPaste={handleHostPaste}
            disabled={disabled}
            styles={inputStyles}
          />
        </FormRow>
      )}
      <FormRow label="Port">
        <TextInput
          placeholder="2101"
          inputMode="numeric"
          value={fields.port}
          onChange={(e) => update({ port: e.currentTarget.value.replace(/[^0-9]/g, '') })}
          disabled={disabled}
          styles={inputStyles}
        />
      </FormRow>
      <FormRow
        label="Mountpoint"
        trailing={type === 'ntripcli' && (
          <ActionIcon
            variant="light"
            color="gray"
            size={30}
            aria-label="Browse mountpoints"
            title={fields.host ? "Choose from the caster's source table" : 'Enter the host first'}
            disabled={disabled || !fields.host}
            onClick={() => setBrowsing(true)}
          >
            <IconListSearch size={14} />
          </ActionIcon>
        )}
      >
        <TextInput
          placeholder="MOUNT"
          value={fields.mount}
          onChange={(e) => update({ mount: e.currentTarget.value })}
          disabled={disabled}
          styles={inputStyles}
        />
      </FormRow>
      {showUser && (
        <FormRow label="User">
          <TextInput
            placeholder="user"
            value={fields.user}
            onChange={(e) => update({ user: e.currentTarget.value })}
            disabled={disabled}
            styles={inputStyles}
          />
        </FormRow>
      )}
      <FormRow label="Password">
        <PasswordInput
          placeholder={passwordMasked ? 'Re-enter the password' : 'password'}
          value={passwordMasked ? '' : fields.password}
          onChange={(e) => update({ password: e.currentTarget.value })}
          disabled={disabled}
          styles={inputStyles}
        />
      </FormRow>
      {browsing && (
        <NtripBrowserModal
          caster={{
            host: fields.host,
            port: Number(fields.port) || DEFAULT_PORT,
            // Without its password the user name is of no use to the caster
            user: passwordMasked ? '' : fields.user,
            password: passwordMasked ? '' : fields.password,
          }}
          current={fields.mount}
          passwordMissing={passwordMasked}
          onSelect={(mount) => update({ mount })}
          onClose={() => setBrowsing(false)}
        />
      )}
    </Stack>
  );
}
