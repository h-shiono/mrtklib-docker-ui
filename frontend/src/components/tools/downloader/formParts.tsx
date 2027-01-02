import { useState, type ReactNode } from 'react';
import { Alert, Anchor, Button, Group, Select, Text, TextInput, type ButtonProps } from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { IconAlertTriangle, IconDownload } from '@tabler/icons-react';
import { ConfigNumberInput } from '../../common/ConfigNumberInput';
import { FormRow } from '../../common/FormRow';
import { dayToYearDoy, yearDoyToDay } from '../../../utils/gnssTime';
import { MONO } from '../../../utils/typography';
import { MAX_FILES, type DownloadRequest } from './api';
import { moveStart, SESSIONS, type DownloadRange, type RangePoint } from './range';

/** Starts a download; resolves when it has ended. */
export type RunDownload = (request: DownloadRequest) => Promise<void>;

const MAX_YEAR = 2099;

/** One end of a range: the day as a date or as year and day of year, and the
 *  session if the source has any. */
function PointRow({ label, value, minYear, sessions, onChange }: {
  label: 'Start' | 'End';
  value: RangePoint;
  minYear: number;
  sessions: boolean;
  onChange: (point: RangePoint) => void;
}) {
  const { year, doy } = dayToYearDoy(value.day);
  const setDay = (day: string) => onChange({ ...value, day });
  // While a number is being typed, it passes through values out of range
  const setYearDoy = (y: number, d: number) => {
    if (y >= minYear && y <= MAX_YEAR && d >= 1 && d <= 366) setDay(yearDoyToDay(y, d));
  };
  return (
    <FormRow label={`${label} day (UTC)`}>
      <Group gap={6} wrap="nowrap">
        <DateInput
          aria-label={`${label} date`}
          value={value.day}
          onChange={(day) => { if (day) setDay(day); }}
          valueFormat="YYYY/MM/DD"
          minDate={`${minYear}-01-01`}
          maxDate={`${MAX_YEAR}-12-31`}
          style={{ flex: 1.2, minWidth: 0 }}
          styles={{ input: { fontFamily: MONO } }}
        />
        <ConfigNumberInput
          aria-label={`${label} year`}
          value={year}
          onChange={(y) => setYearDoy(y, doy)}
          min={minYear}
          max={MAX_YEAR}
          allowDecimal={false}
          style={{ flex: 1, minWidth: 0 }}
        />
        <ConfigNumberInput
          aria-label={`${label} day of year`}
          prefix="DoY "
          value={doy}
          onChange={(d) => setYearDoy(year, d)}
          min={1}
          max={366}
          allowDecimal={false}
          style={{ flex: 1, minWidth: 0 }}
        />
        {sessions && (
          <Select
            aria-label={`${label} session`}
            data={SESSIONS}
            value={value.session}
            allowDeselect={false}
            onChange={(session) => { if (session) onChange({ ...value, session }); }}
            style={{ flex: 0.7, minWidth: 0 }}
          />
        )}
      </Group>
    </FormRow>
  );
}

export function RangeRows({ value, minYear, sessions = false, onChange }: {
  value: DownloadRange;
  minYear: number;
  sessions?: boolean;
  onChange: (range: DownloadRange) => void;
}) {
  const common = { minYear, sessions };
  return (
    <>
      <PointRow {...common} label="Start" value={value.start} onChange={(p) => onChange(moveStart(value, p))} />
      <PointRow {...common} label="End" value={value.end} onChange={(end) => onChange({ ...value, end })} />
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

/** How many files the form asks for, and the button that starts it. */
export function DownloadRow({ count, unit = 'file', disabled, ...button }: {
  /** 0 or less if the end of the range is before its start. */
  count: number;
  unit?: string;
  request: DownloadRequest;
  run: RunDownload;
  disabled?: boolean;
}) {
  const reversed = count < 1;
  const tooMany = count > MAX_FILES;
  return (
    <Group gap="sm" justify="space-between">
      <Text size="xs" c={reversed || tooMany ? 'var(--status-error)' : 'dimmed'}>
        {reversed
          ? 'The end is before the start'
          : <>{count} {unit}{count !== 1 ? 's' : ''} to download{tooMany && `, at most ${MAX_FILES} at once`}</>}
      </Text>
      <DownloadButton {...button} disabled={disabled || reversed || tooMany} />
    </Group>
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
