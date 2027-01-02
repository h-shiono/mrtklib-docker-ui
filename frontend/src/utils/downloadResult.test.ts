import { describe, expect, it } from 'vitest';
import { finishedFiles, summarizeDownload, type DownloadJob } from './downloadResult';

function job(counts: DownloadJob['counts'], extra: Partial<DownloadJob> = {}): DownloadJob {
  return { id: '1', label: 'IGS', dest_dir: '', status: 'done', total: 3, counts, problem: null, started: '', ...extra };
}

describe('summarizeDownload', () => {
  it('is green only when every file is there', () => {
    expect(summarizeDownload(job({ completed: 1, skipped: 1 }))).toEqual({
      title: 'IGS: download complete', message: '1 downloaded, 1 already present', color: 'green',
    });
  });
  it('is red with the reason when nothing was downloaded', () => {
    const s = summarizeDownload(job({ failed: 1 }, { problem: 'x.gz: HTTP 404 Not Found' }));
    expect(s.color).toBe('red');
    expect(s.message).toBe('1 failed. x.gz: HTTP 404 Not Found');
  });
  it('is yellow when a part is missing', () => {
    const s = summarizeDownload(job({ completed: 1, unavailable: 1, failed: 1 }, { problem: 'x.l6: timed out' }));
    expect(s.color).toBe('yellow');
    expect(s.message).toBe('1 downloaded, 1 not in the archive, 1 failed. x.l6: timed out');
  });
  it('says what a cancelled download has finished', () => {
    expect(summarizeDownload(job({ completed: 2 }, { status: 'cancelled' }))).toEqual({
      title: 'IGS: download cancelled', message: '2 downloaded', color: 'yellow',
    });
  });
  it('is not green for an empty result', () => {
    expect(summarizeDownload(job({})).color).toBe('red');
  });
});

it('finishedFiles counts every result', () => {
  expect(finishedFiles(job({ completed: 2, failed: 1 }))).toBe(3);
});
