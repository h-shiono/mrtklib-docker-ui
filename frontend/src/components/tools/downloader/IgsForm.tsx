import { useState } from 'react';
import { Group, Select, Stack, Text } from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';
import { FormRow } from '../../common/FormRow';
import { SectionHeader } from '../../common/SectionHeader';
import { utcYearDoy } from '../../../utils/gnssTime';
import type { CredentialStatus } from './api';
import { CredentialsAlert, DayRows, DestinationRow, DownloadButton, type RunDownload } from './formParts';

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
  const [{ year, doy }, setDay] = useState(() => utcYearDoy(DEFAULT_DAYS_AGO));
  const [destDir, setDestDir] = useState('/workspace/downloads/igs');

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
        <DayRows
          year={year}
          doy={doy}
          minYear={1994}
          onYear={(v) => setDay((d) => ({ ...d, year: v }))}
          onDoy={(v) => setDay((d) => ({ ...d, doy: v }))}
        />
        <DestinationRow value={destDir} onChange={setDestDir} />
      </Stack>

      {credential?.configured === false && (
        <CredentialsAlert account="a NASA Earthdata account" onOpen={onOpenCredentials} />
      )}

      <Group gap="sm" justify="flex-end">
        <DownloadButton
          run={run}
          disabled={!credential?.configured}
          request={{
            label: 'IGS',
            path: '/igs/products',
            body: { year, doy, product_type: productType, analysis_center: center, dest_dir: destDir },
          }}
        />
      </Group>

      <Stack gap={6}>
        <SectionHeader title="Antenna file" />
        <Group gap="sm" justify="space-between">
          <Text size="xs" c="dimmed">igs20.atx from the IGS. No account needed.</Text>
          <DownloadButton
            run={run}
            variant="light"
            leftSection={<IconRefresh size={14} />}
            request={{ label: 'igs20.atx', path: '/igs/atx' }}
          >
            Update igs20.atx
          </DownloadButton>
        </Group>
      </Stack>
    </Stack>
  );
}
