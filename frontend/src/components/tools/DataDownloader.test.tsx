import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { notifications } from '@mantine/notifications';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataDownloader } from './DataDownloader';
import { renderWithMantine } from '../../test/render';

const failed = {
  id: '1', filename: 'x.gz', url: '', dest: '', status: 'failed', size_bytes: 0,
  timestamp: '2027-01-02T00:00:00Z', error: 'HTTP 404 Not Found',
};

/** The backend answers 200 with a failed entry; credentials are configured. */
function mockApi() {
  const posts: { url: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/credentials')) {
      return Response.json({ earthdata: { configured: true, source: 'env' }, gsi: { configured: true, source: 'env' } });
    }
    if (url.endsWith('/status')) return Response.json(posts.length ? [failed] : []);
    posts.push({ url, body: init?.body ? JSON.parse(init.body as string) : {} });
    return Response.json(url.includes('/qzss/') ? [failed] : failed);
  }));
  return posts;
}

const card = (title: string) => {
  const el = screen.getByText(title).closest<HTMLElement>('.mantine-Card-root');
  if (!el) throw new Error(`no card ${title}`);
  return within(el);
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('DataDownloader', () => {
  it.each([
    ['QZSS L6 Files', 'Download'],
    ['IGS Products', 'Download'],
    ['IGS Products', 'Update igs20.atx'],
    ['GSI CORS', 'Download'],
  ])('%s / %s: a failed entry in a 200 response is shown as a failure', async (title, button) => {
    const posts = mockApi();
    const show = vi.spyOn(notifications, 'show').mockReturnValue('id');
    renderWithMantine(<DataDownloader />);
    await waitFor(() => expect(screen.queryByText('Loading credential status...')).toBeNull());
    // "GSI CORS" is also the label of its credential badge
    const scope = title === 'GSI CORS'
      ? within(screen.getByPlaceholderText('e.g. 0200').closest<HTMLElement>('.mantine-Card-root')!)
      : card(title);
    if (title === 'GSI CORS') {
      fireEvent.change(screen.getByPlaceholderText('e.g. 0200'), { target: { value: '0200' } });
    }
    fireEvent.click(scope.getByRole('button', { name: button }));
    await waitFor(() => expect(show).toHaveBeenCalled());
    expect(posts).toHaveLength(1);
    expect(show.mock.calls[0][0]).toMatchObject({ color: 'red' });
    expect(show.mock.calls[0][0].message).toContain('HTTP 404 Not Found');
    // and the reason is in the history
    expect(await screen.findByText('HTTP 404 Not Found')).toBeInTheDocument();
  });

  it('asks for a numeric MADOCA PRN', async () => {
    const posts = mockApi();
    vi.spyOn(notifications, 'show').mockReturnValue('id');
    renderWithMantine(<DataDownloader />);
    fireEvent.click(screen.getByText('MADOCA'));
    fireEvent.click(card('QZSS L6 Files').getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].url).toContain('/qzss/madoca');
    expect(posts[0].body).toMatchObject({ prn: '204', session: 'a' });
  });
});
