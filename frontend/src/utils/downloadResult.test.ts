import { describe, expect, it } from 'vitest';
import { summarizeDownload, type DownloadHistoryEntry } from './downloadResult';

function entry(status: DownloadHistoryEntry['status'], error: string | null = null): DownloadHistoryEntry {
  return { id: status, filename: `${status}.l6`, url: '', dest: '', status, size_bytes: 0, timestamp: '', error };
}

describe('summarizeDownload', () => {
  it('is green only when every file is there', () => {
    expect(summarizeDownload('IGS', [entry('completed'), entry('skipped')])).toEqual({
      title: 'IGS: download complete', message: '1 downloaded, 1 already present', color: 'green',
    });
  });
  it('is red with the reason when nothing was downloaded', () => {
    const s = summarizeDownload('IGS', [entry('failed', 'HTTP 404 Not Found')]);
    expect(s.color).toBe('red');
    expect(s.message).toBe('1 failed. failed.l6: HTTP 404 Not Found');
  });
  it('is yellow when a part is missing, and names a failure before a missing file', () => {
    const s = summarizeDownload('QZSS MADOCA', [
      entry('completed'), entry('unavailable', 'Not in the archive (HTTP 403 Forbidden)'), entry('failed', 'timed out'),
    ]);
    expect(s.color).toBe('yellow');
    expect(s.message).toBe('1 downloaded, 1 not in the archive, 1 failed. failed.l6: timed out');
  });
  it('is not green for an empty result', () => {
    expect(summarizeDownload('IGS', []).color).toBe('red');
  });
});
