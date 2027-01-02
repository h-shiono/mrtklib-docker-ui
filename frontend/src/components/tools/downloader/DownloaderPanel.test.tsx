import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { notifications } from '@mantine/notifications';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithMantine } from '../../../test/render';
import type { CredentialsMap, DownloadSource } from './api';
import { DownloaderPanel } from './DownloaderPanel';

const failed = {
  id: '1', filename: 'x.gz', url: '', dest: '', status: 'failed', size_bytes: 0,
  timestamp: '2027-01-02T00:00:00Z', error: 'HTTP 404 Not Found',
};

const env = { configured: true, source: 'env', stored: false } as const;
const unset = { configured: false, source: null, stored: false } as const;

/** The backend answers 200 with a failed entry. */
function mockApi() {
  const posts: { url: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/status')) return Response.json(posts.length ? [failed] : []);
    posts.push({ url, body: init?.body ? JSON.parse(init.body as string) : {} });
    return Response.json(url.includes('/qzss/') ? [failed] : failed);
  }));
  return posts;
}

function renderPanel(source: DownloadSource | null, credentials: CredentialsMap | null = { earthdata: env, gsi: env }) {
  const onOpenCredentials = vi.fn();
  const panel = (s: DownloadSource | null) =>
    <DownloaderPanel source={s} credentials={credentials} onOpenCredentials={onOpenCredentials} />;
  const { rerender } = renderWithMantine(panel(source));
  return { onOpenCredentials, show: (s: DownloadSource | null) => rerender(panel(s)) };
}

const form = (source: DownloadSource) => within(screen.getByTestId(`download-form-${source}`));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('DownloaderPanel', () => {
  it.each([
    ['qzss', 'Download'],
    ['igs', 'Download'],
    ['igs', 'Update igs20.atx'],
    ['cors', 'Download'],
  ] as const)('%s / %s: a failed entry in a 200 response is shown as a failure', async (source, button) => {
    const posts = mockApi();
    const show = vi.spyOn(notifications, 'show').mockReturnValue('id');
    renderPanel(source);
    if (source === 'cors') {
      fireEvent.change(form('cors').getByLabelText('Station (4 digits)'), { target: { value: '0200' } });
    }
    fireEvent.click(form(source).getByRole('button', { name: button }));
    await waitFor(() => expect(show).toHaveBeenCalled());
    expect(posts).toHaveLength(1);
    expect(show.mock.calls[0][0]).toMatchObject({ color: 'red' });
    expect(show.mock.calls[0][0].message).toContain('HTTP 404 Not Found');
    // and the reason is in the results
    expect(await screen.findByText('HTTP 404 Not Found')).toBeInTheDocument();
  });

  it('asks for a numeric MADOCA PRN', async () => {
    const posts = mockApi();
    vi.spyOn(notifications, 'show').mockReturnValue('id');
    renderPanel('qzss');
    fireEvent.click(screen.getByText('MADOCA'));
    fireEvent.click(form('qzss').getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].url).toContain('/qzss/madoca');
    expect(posts[0].body).toMatchObject({ prn: '204', session: 'a', dest_dir: '/workspace/downloads/madoca' });
  });

  it('keeps what was entered while another source or tool is open', () => {
    mockApi();
    const { show } = renderPanel('cors');
    fireEvent.change(form('cors').getByLabelText('Station (4 digits)'), { target: { value: '0200' } });
    show('igs');
    expect(screen.getByTestId('download-form-cors')).not.toBeVisible();
    show(null);
    show('cors');
    expect(screen.getByTestId('download-form-cors')).toBeVisible();
    expect(form('cors').getByLabelText('Station (4 digits)')).toHaveValue('0200');
  });

  it('links to Credentials only from a source whose account is missing', () => {
    mockApi();
    const { onOpenCredentials } = renderPanel('igs', { earthdata: unset, gsi: env });
    expect(form('igs').getByRole('button', { name: 'Download' })).toBeDisabled();
    expect(form('igs').getByRole('button', { name: 'Update igs20.atx' })).toBeEnabled();
    fireEvent.click(form('igs').getByRole('button', { name: 'Open Credentials' }));
    expect(onOpenCredentials).toHaveBeenCalledOnce();
    expect(form('cors').queryByText('Credentials required')).toBeNull();
    expect(form('qzss').queryByText('Credentials required')).toBeNull();
  });

  it('does not ask for credentials before their status is known', () => {
    mockApi();
    renderPanel('igs', null);
    expect(screen.queryByText('Credentials required')).toBeNull();
  });

  it('shows each file while the request is still running', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(notifications, 'show').mockReturnValue('id');
    let started = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/status')) {
        return Response.json(started ? [{ ...failed, filename: 'first.l6', status: 'completed', error: null }] : []);
      }
      started = true;
      return new Promise<Response>(() => {}); // never answers
    }));
    renderPanel('qzss');
    fireEvent.click(form('qzss').getByRole('button', { name: 'Download' }));
    await vi.advanceTimersByTimeAsync(1500);
    expect(await screen.findByText('first.l6')).toBeInTheDocument();
  });
});
