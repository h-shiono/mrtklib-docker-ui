import { useState } from 'react';
import { Group, SegmentedControl, Select, Stack, Text } from '@mantine/core';
import { FormRow } from '../../common/FormRow';
import { utcYearDoy } from '../../../utils/gnssTime';
import { DayRows, DestinationRow, DownloadButton, type RunDownload } from './formParts';

// The L6 archives lag by about a day
const DEFAULT_DAYS_AGO = 1;

const DEST_DIR: Record<string, string> = {
  CLAS: '/workspace/downloads/clas',
  MADOCA: '/workspace/downloads/madoca',
};

const SESSION_OPTIONS = [
  { value: '*', label: '* (All)' },
  ...Array.from({ length: 24 }, (_, i) => {
    const c = String.fromCharCode(97 + i);
    return { value: c, label: c };
  }),
];

// The PRNs in the MADOCA archive (MADOCA_L6E_PRNS / MADOCA_L6D_PRNS in api/downloader.py)
const MADOCA_L6E_PRNS = ['204', '205', '206', '207', '209', '210', '211'];
const MADOCA_L6D_PRNS = ['200', '201'];

const PRN_OPTIONS = [
  { value: 'all', label: 'all' },
  { group: 'L6E (orbit, clock, bias)', items: MADOCA_L6E_PRNS },
  { group: 'L6D (ionosphere)', items: MADOCA_L6D_PRNS },
];

export function QzssForm({ run }: { run: RunDownload }) {
  const [type, setType] = useState('CLAS');
  const [{ year, doy }, setDay] = useState(() => utcYearDoy(DEFAULT_DAYS_AGO));
  const [session, setSession] = useState('a');
  const [prn, setPrn] = useState(MADOCA_L6E_PRNS[0]);
  const [destDir, setDestDir] = useState(DEST_DIR.CLAS);

  const handleType = (next: string) => {
    setType(next);
    setDestDir(DEST_DIR[next]);
  };

  const madoca = type === 'MADOCA';
  const prnCount = madoca && prn === 'all' ? MADOCA_L6E_PRNS.length + MADOCA_L6D_PRNS.length : 1;
  const fileCount = (session === '*' ? 24 : 1) * prnCount;

  return (
    <Stack gap="sm">
      <Stack gap={6}>
        <FormRow label="Type">
          <SegmentedControl size="xs" fullWidth value={type} onChange={handleType} data={['CLAS', 'MADOCA']} />
        </FormRow>
        <DayRows
          year={year}
          doy={doy}
          minYear={2020}
          onYear={(v) => setDay((d) => ({ ...d, year: v }))}
          onDoy={(v) => setDay((d) => ({ ...d, doy: v }))}
        />
        <FormRow label="Session">
          <Select
            data={SESSION_OPTIONS}
            value={session}
            allowDeselect={false}
            onChange={(v) => setSession(v ?? 'a')}
          />
        </FormRow>
        {madoca && (
          <FormRow label="PRN">
            <Select
              data={PRN_OPTIONS}
              value={prn}
              allowDeselect={false}
              onChange={(v) => setPrn(v ?? MADOCA_L6E_PRNS[0])}
            />
          </FormRow>
        )}
        <DestinationRow value={destDir} onChange={setDestDir} />
      </Stack>

      <Group gap="sm" justify="space-between">
        <Text size="xs" c="dimmed">
          {fileCount} file{fileCount !== 1 ? 's' : ''} to download
        </Text>
        <DownloadButton
          run={run}
          request={{
            label: `QZSS ${type}`,
            path: madoca ? '/qzss/madoca' : '/qzss/clas',
            body: { year, doy, session, dest_dir: destDir, ...(madoca && { prn }) },
          }}
        />
      </Group>
    </Stack>
  );
}
