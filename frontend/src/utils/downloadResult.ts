/** One file of the Data Downloader's history, as the backend returns it. */
export interface DownloadHistoryEntry {
  id: string;
  filename: string;
  url: string;
  dest: string;
  /** `unavailable`: the archive does not have the file. `skipped`: already in `dest`. */
  status: 'completed' | 'downloading' | 'failed' | 'skipped' | 'unavailable' | 'cancelled';
  /** Grows while the file is downloading. */
  size_bytes: number;
  /** The full size, if the server told it. */
  total_bytes: number | null;
  timestamp: string;
  error: string | null;
}

/** A download request running in the backend, or one that has ended. */
export interface DownloadJob {
  id: string;
  label: string;
  dest_dir: string;
  /** `done` also when files failed: see `counts`. */
  status: 'running' | 'done' | 'cancelled';
  /** Files asked for. */
  total: number;
  /** Files that have ended, by status. */
  counts: Partial<Record<DownloadHistoryEntry['status'], number>>;
  /** The first failure, or else the first file the archive does not have. */
  problem: string | null;
  started: string;
}

// A type, not an interface: Mantine's NotificationData has an index signature
export type DownloadSummary = {
  title: string;
  message: string;
  color: 'green' | 'yellow' | 'red';
};

/** Files that have ended, whatever the result. */
export function finishedFiles(job: DownloadJob): number {
  return Object.values(job.counts).reduce((sum, n) => sum + n, 0);
}

/** "3 downloaded, 1 failed" */
export function countsText({ counts }: DownloadJob): string {
  return [
    counts.completed && `${counts.completed} downloaded`,
    counts.skipped && `${counts.skipped} already present`,
    counts.unavailable && `${counts.unavailable} not in the archive`,
    counts.failed && `${counts.failed} failed`,
  ].filter(Boolean).join(', ');
}

/** What to tell the user about a download that has ended. */
export function summarizeDownload(job: DownloadJob): DownloadSummary {
  const { completed = 0, skipped = 0, failed = 0, unavailable = 0 } = job.counts;
  const message = [countsText(job), job.problem].filter(Boolean).join('. ') || 'No files';
  if (job.status === 'cancelled') {
    return { title: `${job.label}: download cancelled`, message, color: 'yellow' };
  }
  if (completed + skipped === 0) {
    return { title: `${job.label}: download failed`, message, color: 'red' };
  }
  if (failed + unavailable > 0) {
    return { title: `${job.label}: partly downloaded`, message, color: 'yellow' };
  }
  return { title: `${job.label}: download complete`, message, color: 'green' };
}
