import { useCallback, useEffect, useRef, useState } from 'react';
import { notifications } from '@mantine/notifications';
import { summarizeDownload } from '../../../utils/downloadResult';
import { API_BASE, cancelDownload, startDownload, type DownloaderStatus } from './api';
import type { RunDownload } from './formParts';

const POLL_MS = 1000;

/**
 * Downloads running in the backend, and their files. They go on without the
 * page, so this also shows the ones started before a reload or in another tab;
 * only those started here are announced when they end.
 */
export function useDownloads(shown: boolean) {
  const [{ jobs, files }, setStatus] = useState<DownloaderStatus>({ jobs: [], files: [] });
  // Jobs started here, and how to tell their button that they have ended
  const waiting = useRef(new Map<string, () => void>());
  // Answers may come in another order than they were asked for
  const asked = useRef(0);
  const applied = useRef(0);

  const refresh = useCallback((): Promise<void> => {
    const order = ++asked.current;
    const expected = [...waiting.current.keys()];
    const apply = (status: DownloaderStatus | null) => {
      if (!status || order < applied.current) return;
      applied.current = order;
      setStatus(status);
      for (const id of expected) {
        const job = status.jobs.find((j) => j.id === id);
        const ended = waiting.current.get(id);
        if (job?.status === 'running' || !ended) continue;
        waiting.current.delete(id);
        ended();
        notifications.show(job
          ? summarizeDownload(job)
          : { title: 'Download interrupted', message: 'The server was restarted.', color: 'red' });
      }
    };
    return fetch(`${API_BASE}/status`)
      .then((resp) => (resp.ok ? resp.json() : null))
      .then(apply)
      .catch(() => {}); // the header reports a lost API
  }, []);

  useEffect(() => {
    if (shown) refresh();
  }, [shown, refresh]);

  // Also while another screen is open, to announce the end
  const active = jobs.some((j) => j.status === 'running');
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [active, refresh]);

  const run: RunDownload = useCallback(async (request) => {
    const job = await startDownload(request);
    if (!job) return;
    const ended = new Promise<void>((resolve) => waiting.current.set(job.id, resolve));
    // Starts the polling, even if the first answer below is lost
    setStatus((s) => ({ ...s, jobs: [job, ...s.jobs.filter((j) => j.id !== job.id)] }));
    refresh();
    await ended;
  }, [refresh]);

  const cancel = useCallback(async (id: string) => {
    await cancelDownload(id);
    await refresh();
  }, [refresh]);

  return { jobs, files, run, cancel };
}
