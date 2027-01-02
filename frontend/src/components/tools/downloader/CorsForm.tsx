import { useState } from 'react';
import { Stack, TextInput } from '@mantine/core';
import { FormRow } from '../../common/FormRow';
import { SectionHeader } from '../../common/SectionHeader';
import type { CredentialStatus } from './api';
import { CredentialsAlert, RangeRows, DestinationRow, DownloadRow, type RunDownload } from './formParts';
import { countDays, singleDay } from './range';

// The daily file of a day is made at about 19:20 UTC of the next day
const DEFAULT_DAYS_AGO = 2;

// Observations and navigation data
const FILES_PER_DAY = 2;

const FIRST_YEAR = 1994;

/** Reference stations. GEONET is the only network until #299. */
export function CorsForm({ run, credential, onOpenCredentials }: {
  run: RunDownload;
  credential: CredentialStatus | undefined;
  onOpenCredentials: () => void;
}) {
  const [station, setStation] = useState('');
  const [range, setRange] = useState(() => singleDay(DEFAULT_DAYS_AGO));
  const [destDir, setDestDir] = useState('/workspace/downloads/gsi');

  return (
    <Stack gap="sm">
      <Stack gap={6}>
        <SectionHeader title="GEONET (GSI, Japan)" />
        <FormRow label="Station (4 characters)">
          <TextInput
            placeholder="e.g. 0200"
            value={station}
            onChange={(e) => setStation(e.currentTarget.value)}
            maxLength={4}
          />
        </FormRow>
        <RangeRows value={range} minYear={FIRST_YEAR} onChange={setRange} />
        <DestinationRow value={destDir} onChange={setDestDir} />
      </Stack>

      {credential?.configured === false && (
        <CredentialsAlert account="a GSI SFTP account" onOpen={onOpenCredentials} />
      )}

      <DownloadRow
        count={countDays(range) * FILES_PER_DAY}
        run={run}
        disabled={!credential?.configured || station.length < 4}
        request={{ path: '/gsi/cors', body: { start: range.start.day, end: range.end.day, station, dest_dir: destDir } }}
      />
    </Stack>
  );
}
