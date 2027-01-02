import { useState } from 'react';
import { Box, Group, ScrollArea, Text, Title } from '@mantine/core';
import { FileBrowserModal } from '../../FileBrowserModal';
import type { CredentialsMap, DownloadSource } from './api';
import { CorsForm } from './CorsForm';
import { DownloadResults } from './DownloadResults';
import { IgsForm } from './IgsForm';
import { JobStatus } from './JobStatus';
import { QzssForm } from './QzssForm';
import { useDownloads } from './useDownloads';

const HEADING: Record<DownloadSource, { title: string; note: string }> = {
  cors: { title: 'CORS Stations', note: 'Reference station observations' },
  igs: { title: 'IGS Products', note: 'NASA CDDIS' },
  qzss: { title: 'QZSS L6', note: 'CLAS and MADOCA-PPP archives' },
};

/**
 * Downloads: the form of one source on the left, the results of all on the
 * right. Every form stays mounted, and so does the panel (`source` is null
 * while another tool is open), so switching does not reset what was entered.
 */
export function DownloaderPanel({ source, credentials, onOpenCredentials }: {
  source: DownloadSource | null;
  credentials: CredentialsMap | null;
  onOpenCredentials: () => void;
}) {
  const { jobs, files, run, cancel } = useDownloads(source !== null);
  const [folder, setFolder] = useState<string | null>(null);
  const running = jobs.filter((j) => j.status === 'running');

  const heading = source && HEADING[source];
  const forms: Record<DownloadSource, React.ReactNode> = {
    cors: <CorsForm run={run} shown={source === 'cors'} credentials={credentials} onOpenCredentials={onOpenCredentials} />,
    igs: <IgsForm run={run} credential={credentials?.earthdata} onOpenCredentials={onOpenCredentials} />,
    qzss: <QzssForm run={run} />,
  };

  return (
    <Box style={{ height: '100%', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      <Group gap="xs" px="md" py={8} style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}>
        <Title order={5}>{heading?.title}</Title>
        <Text size="xs" c="dimmed">{heading?.note}</Text>
      </Group>

      <Box style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        <ScrollArea style={{ width: '55%', flexShrink: 0 }}>
          {(Object.keys(forms) as DownloadSource[]).map((id) => (
            <Box key={id} p="md" data-testid={`download-form-${id}`} style={{ display: id === source ? undefined : 'none' }}>
              {forms[id]}
            </Box>
          ))}
        </ScrollArea>

        <Box
          style={{
            width: '45%',
            flexShrink: 0,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            borderLeft: '1px solid var(--mantine-color-default-border)',
          }}
        >
          {(running.length > 0 ? running : jobs.slice(0, 1)).map((job) => (
            <JobStatus key={job.id} job={job} onCancel={cancel} onOpenFolder={setFolder} />
          ))}
          <DownloadResults history={files} />
        </Box>
      </Box>

      <FileBrowserModal
        opened={folder !== null}
        onClose={() => setFolder(null)}
        title="Downloaded files"
        initialPath={folder ?? undefined}
      />
    </Box>
  );
}
