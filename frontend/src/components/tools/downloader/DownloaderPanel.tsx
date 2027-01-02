import { useCallback, useEffect, useState } from 'react';
import { Box, Group, ScrollArea, Text, Title } from '@mantine/core';
import type { DownloadHistoryEntry } from '../../../utils/downloadResult';
import { API_BASE, requestDownload, type CredentialsMap, type DownloadSource } from './api';
import { CorsForm } from './CorsForm';
import { DownloadResults } from './DownloadResults';
import type { RunDownload } from './formParts';
import { IgsForm } from './IgsForm';
import { QzssForm } from './QzssForm';

const HEADING: Record<DownloadSource, { title: string; note: string }> = {
  cors: { title: 'CORS Stations', note: 'Reference station observations' },
  igs: { title: 'IGS Products', note: 'NASA CDDIS' },
  qzss: { title: 'QZSS L6', note: 'CLAS and MADOCA-PPP archives' },
};

const POLL_MS = 1000;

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
  const [history, setHistory] = useState<DownloadHistoryEntry[]>([]);
  const [requests, setRequests] = useState(0);

  const fetchHistory = useCallback(async () => {
    try {
      const resp = await fetch(`${API_BASE}/status`);
      if (resp.ok) setHistory(await resp.json());
    } catch {
      // the header reports a lost API
    }
  }, []);

  const shown = source !== null;
  useEffect(() => {
    if (shown) fetchHistory();
  }, [shown, fetchHistory]);

  // A request answers when its last file is done: poll to show each file as it
  // ends. The history also holds downloads another browser tab started.
  const active = requests > 0 || history.some((h) => h.status === 'downloading');
  useEffect(() => {
    if (!active || !shown) return;
    const timer = setInterval(fetchHistory, POLL_MS);
    return () => clearInterval(timer);
  }, [active, shown, fetchHistory]);

  const run: RunDownload = async (request) => {
    setRequests((n) => n + 1);
    try {
      await requestDownload(request);
    } finally {
      setRequests((n) => n - 1);
      fetchHistory();
    }
  };

  const heading = source && HEADING[source];
  const forms: Record<DownloadSource, React.ReactNode> = {
    cors: <CorsForm run={run} credential={credentials?.gsi} onOpenCredentials={onOpenCredentials} />,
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
          <DownloadResults history={history} />
        </Box>
      </Box>
    </Box>
  );
}
