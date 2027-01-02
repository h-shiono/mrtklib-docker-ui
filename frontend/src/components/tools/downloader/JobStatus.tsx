import { useState } from 'react';
import { Button, Group, Progress, Stack, Text } from '@mantine/core';
import { IconFolderOpen, IconPlayerStop } from '@tabler/icons-react';
import { countsText, finishedFiles, type DownloadJob } from '../../../utils/downloadResult';
import { MONO } from '../../../utils/typography';

/** A running download with Cancel, or the last one with its result. */
export function JobStatus({ job, onCancel, onOpenFolder }: {
  job: DownloadJob;
  onCancel: (id: string) => Promise<void>;
  onOpenFolder: (dir: string) => void;
}) {
  const [cancelling, setCancelling] = useState(false);
  const running = job.status === 'running';
  const finished = finishedFiles(job);
  const counts = countsText(job);

  const handleCancel = async () => {
    setCancelling(true);
    try {
      await onCancel(job.id);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <Stack
      gap={6}
      px="sm"
      py={8}
      component="section"
      aria-label={`${job.label} download`}
      style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}
    >
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Text size="xs" style={{ minWidth: 0 }}>
          <Text span inherit fw={500}>{job.label}</Text>{' '}
          <Text span inherit style={{ fontFamily: MONO }}>{finished} / {job.total}</Text>
          {job.status === 'cancelled' && ', cancelled'}
          {counts && <Text span inherit c="dimmed"> ({counts})</Text>}
        </Text>
        <Group gap={6} wrap="nowrap">
          {running && (
            <Button
              size="compact-xs"
              color="red"
              variant="light"
              leftSection={<IconPlayerStop size={14} />}
              onClick={handleCancel}
              loading={cancelling}
            >
              Cancel
            </Button>
          )}
          {(job.counts.completed || job.counts.skipped) && (
            <Button
              size="compact-xs"
              variant="default"
              leftSection={<IconFolderOpen size={14} />}
              onClick={() => onOpenFolder(job.dest_dir)}
            >
              Open folder
            </Button>
          )}
        </Group>
      </Group>
      {running && job.total > 1 && (
        <Progress value={(finished / job.total) * 100} size="sm" aria-label="Files finished" />
      )}
    </Stack>
  );
}
