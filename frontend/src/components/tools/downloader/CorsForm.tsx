import { useState } from 'react';
import { Group, Stack, TextInput } from '@mantine/core';
import { FormRow } from '../../common/FormRow';
import { SectionHeader } from '../../common/SectionHeader';
import { utcYearDoy } from '../../../utils/gnssTime';
import type { CredentialStatus } from './api';
import { CredentialsAlert, DayRows, DestinationRow, DownloadButton, type RunDownload } from './formParts';

const DEFAULT_DAYS_AGO = 1;

/** Reference stations. GEONET is the only network until #299. */
export function CorsForm({ run, credential, onOpenCredentials }: {
  run: RunDownload;
  credential: CredentialStatus | undefined;
  onOpenCredentials: () => void;
}) {
  const [station, setStation] = useState('');
  const [{ year, doy }, setDay] = useState(() => utcYearDoy(DEFAULT_DAYS_AGO));
  const [destDir, setDestDir] = useState('/workspace/downloads/gsi');

  return (
    <Stack gap="sm">
      <Stack gap={6}>
        <SectionHeader title="GEONET (GSI, Japan)" />
        <FormRow label="Station (4 digits)">
          <TextInput
            placeholder="e.g. 0200"
            value={station}
            onChange={(e) => setStation(e.currentTarget.value)}
            maxLength={4}
          />
        </FormRow>
        <DayRows
          year={year}
          doy={doy}
          minYear={2000}
          onYear={(v) => setDay((d) => ({ ...d, year: v }))}
          onDoy={(v) => setDay((d) => ({ ...d, doy: v }))}
        />
        <DestinationRow value={destDir} onChange={setDestDir} />
      </Stack>

      {credential?.configured === false && (
        <CredentialsAlert account="a GSI account" onOpen={onOpenCredentials} />
      )}

      <Group gap="sm" justify="flex-end">
        <DownloadButton
          run={run}
          disabled={!credential?.configured || station.length < 4}
          request={{ label: 'GEONET', path: '/gsi/cors', body: { station, year, doy, dest_dir: destDir } }}
        />
      </Group>
    </Stack>
  );
}
