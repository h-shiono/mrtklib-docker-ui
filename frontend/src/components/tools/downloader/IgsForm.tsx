import { useState } from 'react';
import { Group, Select, Stack, Text } from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';
import { FormRow } from '../../common/FormRow';
import { SectionHeader } from '../../common/SectionHeader';
import { gpsWeekOfDay } from '../../../utils/gnssTime';
import type { CredentialStatus } from './api';
import {
  CredentialsAlert, RangeRows, DestinationRow, DownloadButton, DownloadRow, type RunDownload,
} from './formParts';
import { countDays, singleDay } from './range';

// The final orbits and clocks lag by about two weeks
const DEFAULT_DAYS_AGO = 14;

const PRODUCT_TYPES = ['brdc', 'sp3', 'clk', 'erp'];
const ANALYSIS_CENTERS = ['IGS', 'GFZ', 'COD', 'JPL', 'ESA'];

export function IgsForm({ run, credential, onOpenCredentials }: {
  run: RunDownload;
  credential: CredentialStatus | undefined;
  onOpenCredentials: () => void;
}) {
  const [productType, setProductType] = useState('brdc');
  const [center, setCenter] = useState('IGS');
  const [range, setRange] = useState(() => singleDay(DEFAULT_DAYS_AGO));
  const [destDir, setDestDir] = useState('/workspace/downloads/igs');

  // The ERP product is one file a week
  const days = countDays(range);
  const fileCount = productType === 'erp' && days > 0
    ? gpsWeekOfDay(range.end.day) - gpsWeekOfDay(range.start.day) + 1
    : days;

  return (
    <Stack gap="sm">
      <Stack gap={6}>
        <SectionHeader title="Products" />
        <FormRow label="Product type">
          <Select
            data={PRODUCT_TYPES}
            value={productType}
            allowDeselect={false}
            onChange={(v) => setProductType(v ?? 'brdc')}
          />
        </FormRow>
        <FormRow label="Analysis center">
          <Select
            data={ANALYSIS_CENTERS}
            value={center}
            allowDeselect={false}
            onChange={(v) => setCenter(v ?? 'IGS')}
          />
        </FormRow>
        <RangeRows value={range} minYear={1994} onChange={setRange} />
        <DestinationRow value={destDir} onChange={setDestDir} />
      </Stack>

      {credential?.configured === false && (
        <CredentialsAlert account="a NASA Earthdata account" onOpen={onOpenCredentials} />
      )}

      <DownloadRow
        count={fileCount}
        run={run}
        disabled={!credential?.configured}
        request={{
          path: '/igs/products',
          body: {
            start: range.start.day, end: range.end.day,
            product_type: productType, analysis_center: center, dest_dir: destDir,
          },
        }}
      />

      <Stack gap={6}>
        <SectionHeader title="Antenna file" />
        <Group gap="sm" justify="space-between">
          <Text size="xs" c="dimmed">igs20.atx from the IGS. No account needed.</Text>
          <DownloadButton
            run={run}
            variant="light"
            leftSection={<IconRefresh size={14} />}
            request={{ path: '/igs/atx' }}
          >
            Update igs20.atx
          </DownloadButton>
        </Group>
      </Stack>
    </Stack>
  );
}
