import { useState } from 'react';
import { SegmentedControl, Select, Stack } from '@mantine/core';
import { FormRow } from '../../common/FormRow';
import { RangeRows, DestinationRow, DownloadRow, type RunDownload } from './formParts';
import { countSessions, singleDay } from './range';

// The L6 archives lag by about a day
const DEFAULT_DAYS_AGO = 1;

const DEST_DIR: Record<string, string> = {
  CLAS: '/workspace/downloads/clas',
  MADOCA: '/workspace/downloads/madoca',
};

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
  const [range, setRange] = useState(() => singleDay(DEFAULT_DAYS_AGO));
  const [prn, setPrn] = useState(MADOCA_L6E_PRNS[0]);
  const [destDir, setDestDir] = useState(DEST_DIR.CLAS);

  const handleType = (next: string) => {
    setType(next);
    setDestDir(DEST_DIR[next]);
  };

  const madoca = type === 'MADOCA';
  const prnCount = madoca && prn === 'all' ? MADOCA_L6E_PRNS.length + MADOCA_L6D_PRNS.length : 1;
  const fileCount = countSessions(range) * prnCount;

  return (
    <Stack gap="sm">
      <Stack gap={6}>
        <FormRow label="Type">
          <SegmentedControl size="xs" fullWidth value={type} onChange={handleType} data={['CLAS', 'MADOCA']} />
        </FormRow>
        <RangeRows value={range} minYear={2020} sessions onChange={setRange} />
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

      <DownloadRow
        count={fileCount}
        run={run}
        request={{
          path: madoca ? '/qzss/madoca' : '/qzss/clas',
          body: {
            start: range.start.day, start_session: range.start.session,
            end: range.end.day, end_session: range.end.session,
            dest_dir: destDir, ...(madoca && { prn }),
          },
        }}
      />
    </Stack>
  );
}
