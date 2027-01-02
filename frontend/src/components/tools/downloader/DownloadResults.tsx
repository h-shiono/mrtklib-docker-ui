import { Box, ScrollArea, Table, Text } from '@mantine/core';
import { EmptyState } from '../../common/EmptyState';
import { StatusBadge } from '../../common/StatusBadge';
import type { DownloadHistoryEntry } from '../../../utils/downloadResult';
import type { StatusTone } from '../../../utils/status';
import { FONT_SIZE, MONO } from '../../../utils/typography';

const TONE: Record<DownloadHistoryEntry['status'], StatusTone> = {
  completed: 'ok',
  cancelled: 'off',
  downloading: 'starting',
  failed: 'error',
  skipped: 'off',
  unavailable: 'warn',
};

function formatBytes(bytes: number): string {
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

/** "45%" once the server has told the size of the file. */
function progress({ size_bytes, total_bytes }: DownloadHistoryEntry): string {
  // "downloading" does not fit beside a full IGS file name
  return total_bytes ? `${Math.min(100, Math.floor((size_bytes / total_bytes) * 100))}%` : 'fetching';
}

/** The files of all downloads, newest first. */
export function DownloadResults({ history }: { history: DownloadHistoryEntry[] }) {
  if (history.length === 0) return <EmptyState>No downloads yet.</EmptyState>;
  return (
    <ScrollArea style={{ flex: 1, minHeight: 0 }}>
      <Table fz={FONT_SIZE.body} stickyHeader layout="fixed">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>File</Table.Th>
            <Table.Th w={80}>Size</Table.Th>
            <Table.Th w={130}>Status</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {history.map((entry) => (
            <Table.Tr key={entry.id}>
              <Table.Td style={{ overflowWrap: 'anywhere' }}>
                <Box title={entry.dest} style={{ fontFamily: MONO }}>{entry.filename}</Box>
                {entry.error && (
                  <Text
                    c={entry.status === 'failed' ? 'var(--status-error)' : 'dimmed'}
                    style={{ fontSize: FONT_SIZE.label }}
                  >
                    {entry.error}
                  </Text>
                )}
                <Text c="dimmed" style={{ fontFamily: MONO, fontSize: FONT_SIZE.label }}>
                  {new Date(entry.timestamp).toLocaleString()}
                </Text>
              </Table.Td>
              <Table.Td style={{ fontFamily: MONO }}>
                {entry.size_bytes > 0 ? formatBytes(entry.size_bytes) : '-'}
              </Table.Td>
              <Table.Td>
                <StatusBadge tone={TONE[entry.status] ?? 'off'}>
                  {entry.status === 'downloading' ? progress(entry) : entry.status}
                </StatusBadge>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </ScrollArea>
  );
}
