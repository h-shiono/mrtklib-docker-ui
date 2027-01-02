/** One file of the Data Downloader's history, as the backend returns it. */
export interface DownloadHistoryEntry {
  id: string;
  filename: string;
  url: string;
  dest: string;
  /** `unavailable`: the archive does not have the file. `skipped`: already in `dest`. */
  status: 'completed' | 'downloading' | 'failed' | 'skipped' | 'unavailable';
  size_bytes: number;
  timestamp: string;
  error: string | null;
}

// A type, not an interface: Mantine's NotificationData has an index signature
export type DownloadSummary = {
  title: string;
  message: string;
  color: 'green' | 'yellow' | 'red';
};

/**
 * What to tell the user about a finished download request. The backend answers
 * 200 for a failed download too, so the result is in the entries' `status`.
 */
export function summarizeDownload(label: string, entries: DownloadHistoryEntry[]): DownloadSummary {
  const count = (status: DownloadHistoryEntry['status']) => entries.filter((e) => e.status === status).length;
  const completed = count('completed');
  const skipped = count('skipped');
  const unavailable = count('unavailable');
  const failed = entries.length - completed - skipped - unavailable;
  const present = completed + skipped;

  // The first real failure says more than a file the archive does not have.
  const cause = entries.find((e) => e.status === 'failed') ?? entries.find((e) => e.status === 'unavailable');
  const reason = cause ? `${cause.filename}: ${cause.error ?? 'unknown error'}` : null;

  const counts = [
    completed > 0 && `${completed} downloaded`,
    skipped > 0 && `${skipped} already present`,
    unavailable > 0 && `${unavailable} not in the archive`,
    failed > 0 && `${failed} failed`,
  ].filter(Boolean).join(', ');

  if (present === 0) {
    return { title: `${label}: download failed`, message: [counts, reason].filter(Boolean).join('. ') || 'No files', color: 'red' };
  }
  if (failed > 0 || unavailable > 0) {
    return { title: `${label}: partly downloaded`, message: [counts, reason].filter(Boolean).join('. '), color: 'yellow' };
  }
  return { title: `${label}: download complete`, message: counts, color: 'green' };
}
