import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { notifications } from '@mantine/notifications';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithMantine } from '../../../test/render';
import type { DownloadHistoryEntry, DownloadJob } from '../../../utils/downloadResult';
import type { CredentialsMap, DownloaderStatus, DownloadSource } from './api';
import { DownloaderPanel } from './DownloaderPanel';

const env = { configured: true, source: 'env', stored: false } as const;
const unset = { configured: false, source: null, stored: false } as const;

const file = (extra: Partial<DownloadHistoryEntry> = {}): DownloadHistoryEntry => ({
  id: '1', filename: 'x.gz', url: '', dest: '', status: 'completed', size_bytes: 10, total_bytes: null,
  timestamp: '2027-01-02T00:00:00Z', error: null, ...extra,
});
const job = (extra: Partial<DownloadJob> = {}): DownloadJob => ({
  id: 'j1', label: 'QZSS CLAS', dest_dir: '/workspace/downloads/clas', status: 'running', total: 3,
  counts: {}, problem: null, started: '2027-01-02T00:00:00Z', ...extra,
});

/** The backend: a POST starts `job()`, and `status` is what it answers then. */
let status: DownloaderStatus;
let posts: { url: string; body: Record<string, unknown> }[];
let show: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2027-01-02T04:00:00Z'), shouldAdvanceTime: true });
  status = { jobs: [], files: [] };
  posts = [];
  show = vi.spyOn(notifications, 'show').mockReturnValue('id');
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/downloader/status') return Response.json(status);
    if (url.startsWith('/api/files/roots')) {
      return Response.json([{ path: '/workspace', label: 'Workspace', writable: true, mounted: true }]);
    }
    if (url.startsWith('/api/files/browse')) {
      const path = new URL(url, 'http://x').searchParams.get('path')!;
      return Response.json({ path, parent: null, items: [{ name: 'x.l6', path: `${path}/x.l6`, type: 'file', size: 1, modified: null }] });
    }
    posts.push({ url, body: init?.body ? JSON.parse(init.body as string) : {} });
    return Response.json(job());
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderPanel(source: DownloadSource | null, credentials: CredentialsMap | null = { earthdata: env, gsi: env }) {
  const onOpenCredentials = vi.fn();
  const panel = (s: DownloadSource | null) =>
    <DownloaderPanel source={s} credentials={credentials} onOpenCredentials={onOpenCredentials} />;
  const { rerender } = renderWithMantine(panel(source));
  return { onOpenCredentials, show: (s: DownloadSource | null) => rerender(panel(s)) };
}

const form = (source: DownloadSource) => within(screen.getByTestId(`download-form-${source}`));
const change = (source: DownloadSource, label: string, value: string) =>
  fireEvent.change(form(source).getByLabelText(label), { target: { value } });
function pick(source: DownloadSource, label: string, option: string) {
  // the open list has the same label
  const input = form(source).getByLabelText(label, { selector: 'input' });
  fireEvent.click(input);
  const list = document.getElementById(input.getAttribute('aria-controls')!)!;
  fireEvent.click(within(list).getByRole('option', { name: option }));
}
const poll = () => act(() => vi.advanceTimersByTimeAsync(1100));

async function start(source: DownloadSource, button = 'Download') {
  status = { jobs: [job()], files: [] };
  fireEvent.click(form(source).getByRole('button', { name: button }));
  await waitFor(() => expect(posts).toHaveLength(1));
  await poll();
}

describe('DownloaderPanel forms', () => {
  it('asks for one session by default, the first of yesterday', async () => {
    renderPanel('qzss');
    expect(form('qzss').getByText('1 file to download')).toBeInTheDocument();
    await start('qzss');
    expect(posts[0]).toEqual({
      url: '/api/downloader/qzss/clas',
      body: {
        start: '2027-01-01', start_session: 'a', end: '2027-01-01', end_session: 'a',
        dest_dir: '/workspace/downloads/clas',
      },
    });
  });

  it('counts the sessions from the start to the end', async () => {
    renderPanel('qzss');
    change('qzss', 'Start year', '2026');
    change('qzss', 'Start day of year', '364');
    pick('qzss', 'Start session', 'w');
    change('qzss', 'End date', '2026/12/31');
    pick('qzss', 'End session', 'b');
    expect(form('qzss').getByText('4 files to download')).toBeInTheDocument();
    await start('qzss');
    expect(posts[0].body).toMatchObject({
      start: '2026-12-30', start_session: 'w', end: '2026-12-31', end_session: 'b',
    });
  });

  it('has days without sessions for the other sources', async () => {
    renderPanel('cors');
    expect(form('cors').queryByLabelText('Start session')).toBeNull();
    change('cors', 'Station (4 characters)', '0200');
    change('cors', 'Start date', '2026/12/16');
    expect(form('cors').getByLabelText('End day of year')).toHaveValue('DoY 350');
    change('cors', 'End day of year', '352');
    expect(form('cors').getByText('6 files to download')).toBeInTheDocument();
    await start('cors');
    expect(posts[0].body).toEqual({
      start: '2026-12-16', end: '2026-12-18', station: '0200', dest_dir: '/workspace/downloads/gsi',
    });
  });

  it.each([['Start date', '1994/03/21'], ['Start year', '1994']])('reaches the first GEONET year by %s', async (label, value) => {
    renderPanel('cors');
    change('cors', 'Station (4 characters)', '0200');
    change('cors', label, value);
    await start('cors');
    expect(posts[0].body.start).toMatch(/^1994-/);
  });

  it('does not start with the end before the start', () => {
    renderPanel('igs');
    change('igs', 'End date', '2026/01/01');
    expect(form('igs').getByText('The end is before the start')).toBeInTheDocument();
    expect(form('igs').getByRole('button', { name: 'Download' })).toBeDisabled();
  });

  it('counts a weekly product once a week', () => {
    renderPanel('igs');
    change('igs', 'Start date', '2026/01/03');
    change('igs', 'End date', '2026/01/10');
    expect(form('igs').getByText('8 files to download')).toBeInTheDocument();
    pick('igs', 'Product type', 'erp');
    expect(form('igs').getByText('2 files to download')).toBeInTheDocument();
  });

  it('refuses more files than the backend takes', () => {
    renderPanel('qzss');
    change('qzss', 'Start date', '2026/01/01');
    change('qzss', 'End date', '2026/02/11');
    pick('qzss', 'End session', 'x');
    expect(form('qzss').getByText('1008 files to download, at most 1000 at once')).toBeInTheDocument();
    expect(form('qzss').getByRole('button', { name: 'Download' })).toBeDisabled();
  });

  it('asks for a numeric MADOCA PRN', async () => {
    renderPanel('qzss');
    fireEvent.click(screen.getByText('MADOCA'));
    await start('qzss');
    expect(posts[0].url).toContain('/qzss/madoca');
    expect(posts[0].body).toMatchObject({ prn: '204', start_session: 'a', dest_dir: '/workspace/downloads/madoca' });
  });

  it('keeps what was entered while another source or tool is open', () => {
    const panel = renderPanel('cors');
    fireEvent.change(form('cors').getByLabelText('Station (4 characters)'), { target: { value: '0200' } });
    panel.show('igs');
    expect(screen.getByTestId('download-form-cors')).not.toBeVisible();
    panel.show(null);
    panel.show('cors');
    expect(screen.getByTestId('download-form-cors')).toBeVisible();
    expect(form('cors').getByLabelText('Station (4 characters)')).toHaveValue('0200');
  });

  it('links to Credentials only from a source whose account is missing', () => {
    const { onOpenCredentials } = renderPanel('igs', { earthdata: unset, gsi: env });
    expect(form('igs').getByRole('button', { name: 'Download' })).toBeDisabled();
    expect(form('igs').getByRole('button', { name: 'Update igs20.atx' })).toBeEnabled();
    fireEvent.click(form('igs').getByRole('button', { name: 'Open Credentials' }));
    expect(onOpenCredentials).toHaveBeenCalledOnce();
    expect(form('cors').queryByText('Credentials required')).toBeNull();
    expect(form('qzss').queryByText('Credentials required')).toBeNull();
  });

  it('does not ask for credentials before their status is known', () => {
    renderPanel('igs', null);
    expect(screen.queryByText('Credentials required')).toBeNull();
  });
});

describe('DownloaderPanel results', () => {
  it('shows progress while running and announces a failure at the end', async () => {
    renderPanel('qzss');
    await start('qzss');
    status = {
      jobs: [job({ counts: { completed: 1 } })],
      files: [file({ id: '2', filename: 'b.l6', status: 'downloading', size_bytes: 450, total_bytes: 1000 }), file({ filename: 'a.l6' })],
    };
    await poll();
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    expect(screen.getByText('45%')).toBeInTheDocument();
    expect(form('qzss').getByRole('button', { name: 'Download' })).toBeDisabled();
    expect(show).not.toHaveBeenCalled();

    status = {
      jobs: [job({ status: 'done', counts: { failed: 3 }, problem: 'b.l6: HTTP 404 Not Found' })],
      files: [file({ status: 'failed', error: 'HTTP 404 Not Found' })],
    };
    await poll();
    expect(show).toHaveBeenCalledOnce();
    expect(show.mock.calls[0][0]).toMatchObject({ color: 'red', message: '3 failed. b.l6: HTTP 404 Not Found' });
    expect(screen.getByText('HTTP 404 Not Found')).toBeInTheDocument();
    expect(form('qzss').getByRole('button', { name: 'Download' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('announces the end also while another tool is open', async () => {
    const panel = renderPanel('qzss');
    await start('qzss');
    panel.show(null);
    status = { jobs: [job({ status: 'done', counts: { completed: 3 } })], files: [] };
    await poll();
    expect(show.mock.calls[0][0]).toMatchObject({ color: 'green' });
  });

  it('cancels a download that was running before the page was opened', async () => {
    status = { jobs: [job({ counts: { completed: 1 } })], files: [] };
    renderPanel('cors');
    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    status = { jobs: [job({ status: 'cancelled', counts: { completed: 1 } })], files: [] };
    fireEvent.click(cancel);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull());
    expect(posts.map((p) => p.url)).toEqual(['/api/downloader/jobs/j1/cancel']);
    expect(screen.getByText(/cancelled/)).toBeInTheDocument();
  });

  it('frees the form if the server was restarted', async () => {
    renderPanel('qzss');
    await start('qzss');
    status = { jobs: [], files: [] };
    await poll();
    expect(show.mock.calls[0][0]).toMatchObject({ title: 'Download interrupted' });
    expect(form('qzss').getByRole('button', { name: 'Download' })).toBeEnabled();
  });

  it('opens the destination in the file browser', async () => {
    status = { jobs: [job({ status: 'done', counts: { completed: 3 } })], files: [] };
    renderPanel('qzss');
    fireEvent.click(await screen.findByRole('button', { name: 'Open folder' }));
    expect(await screen.findByText('x.l6')).toBeInTheDocument();
    expect(screen.getByText('/workspace/downloads/clas')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Select' })).toBeNull();
  });
});
