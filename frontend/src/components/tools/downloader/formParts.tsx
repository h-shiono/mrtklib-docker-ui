import { useState, type ReactNode } from 'react';
import { Alert, Anchor, Button, NumberInput, TextInput, type ButtonProps } from '@mantine/core';
import { IconAlertTriangle, IconDownload } from '@tabler/icons-react';
import { FormRow } from '../../common/FormRow';
import { MONO } from '../../../utils/typography';
import type { DownloadRequest } from './api';

/** Starts a download; resolves when it has ended. */
export type RunDownload = (request: DownloadRequest) => Promise<void>;

export function DayRows({ year, doy, minYear, onYear, onDoy }: {
  year: number;
  doy: number;
  minYear: number;
  onYear: (year: number) => void;
  onDoy: (doy: number) => void;
}) {
  return (
    <>
      <FormRow label="Year">
        <NumberInput
          value={year}
          onChange={(v) => onYear(typeof v === 'number' ? v : new Date().getFullYear())}
          min={minYear}
          max={2099}
        />
      </FormRow>
      <FormRow label="DoY">
        <NumberInput
          value={doy}
          onChange={(v) => onDoy(typeof v === 'number' ? v : 1)}
          min={1}
          max={366}
        />
      </FormRow>
    </>
  );
}

export function DestinationRow({ value, onChange }: { value: string; onChange: (dir: string) => void }) {
  return (
    <FormRow label="Destination directory">
      <TextInput
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        styles={{ input: { fontFamily: MONO } }}
      />
    </FormRow>
  );
}

export function CredentialsAlert({ account, onOpen }: { account: string; onOpen: () => void }) {
  return (
    <Alert icon={<IconAlertTriangle size={16} />} color="yellow" variant="light" title="Credentials required">
      This source needs {account}.{' '}
      <Anchor component="button" type="button" size="sm" onClick={onOpen}>Open Credentials</Anchor>
    </Alert>
  );
}

/** A button that stays busy until its download has ended. */
export function DownloadButton({ request, run, children = 'Download', leftSection = <IconDownload size={16} />, ...props }: {
  request: DownloadRequest;
  run: RunDownload;
  children?: ReactNode;
} & Pick<ButtonProps, 'variant' | 'disabled' | 'leftSection'>) {
  const [loading, setLoading] = useState(false);
  const handleClick = async () => {
    setLoading(true);
    try {
      await run(request);
    } finally {
      setLoading(false);
    }
  };
  return (
    <Button size="xs" leftSection={leftSection} onClick={handleClick} loading={loading} {...props}>
      {children}
    </Button>
  );
}
