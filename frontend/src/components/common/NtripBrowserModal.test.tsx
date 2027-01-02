import { useState } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mountpoint } from '../../api/ntrip';
import { renderWithMantine } from '../../test/render';
import type { StreamType } from '../../types/streamConfig';
import { NtripPathFields } from './NtripPathFields';

const entry = (mountpoint: string, extra: Partial<Mountpoint> = {}): Mountpoint => ({
  mountpoint, identifier: '', format: 'RTCM 3.2', format_details: '', nav_system: 'GPS', network: '', country: '',
  lat: null, lon: null, nmea: false, authentication: 'N', bitrate: null, ...extra,
});

let posts: { url: string; body: Record<string, unknown> }[];
let reply: () => Response;

beforeEach(() => {
  posts = [];
  reply = () => Response.json([
    entry('VRS1', { country: 'JPN', nmea: true, authentication: 'B' }),
    entry('BASE2', { country: 'FRA', lat: 45.5, lon: 6 }),
  ]);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    posts.push({ url, body: JSON.parse(String(init?.body)) });
    return reply();
  }));
});
afterEach(() => vi.unstubAllGlobals());

function Harness({ initial, type = 'ntripcli' }: { initial: string; type?: StreamType }) {
  const [path, setPath] = useState(initial);
  return (
    <>
      <NtripPathFields type={type} value={path} onChange={setPath} />
      <output data-testid="path">{path}</output>
    </>
  );
}

const browse = () => screen.getByRole('button', { name: 'Browse mountpoints' });
const row = (name: string) => screen.getByRole('button', { name }).closest('tr') as HTMLElement;
const count = () => within(screen.getByRole('dialog')).getByRole('status').textContent;
const path = () => screen.getByTestId('path').textContent;

describe('NtripBrowserModal', () => {
  it('asks with the fields entered, and a chosen row fills in the mountpoint only', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Harness initial="me:p%25w@caster.test:2102/OLD" />);
    await user.click(browse());
    await screen.findByRole('button', { name: 'VRS1' });
    expect(posts).toEqual([{
      url: '/api/ntrip/sourcetable',
      body: { host: 'caster.test', port: 2102, user: 'me', password: 'p%w' },
    }]);
    expect(within(row('VRS1')).getByText('Needed')).toBeTruthy();
    expect(within(row('BASE2')).getByText('45.50, 6.00')).toBeTruthy();
    await user.click(within(row('BASE2')).getByText('FRA'));
    expect(path()).toBe('me:p%25w@caster.test:2102/BASE2');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('can be used with the keyboard', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Harness initial="caster.test" />);
    await user.click(browse());
    (await screen.findByRole('button', { name: 'VRS1' })).focus();
    await user.keyboard('{Enter}');
    expect(path()).toBe('caster.test/VRS1');
    expect(posts[0].body.port).toBe(2101);
  });

  it('searches and sorts', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Harness initial="caster.test" />);
    await user.click(browse());
    await screen.findByRole('button', { name: 'VRS1' });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Search mountpoints' })));
    await user.click(screen.getByRole('button', { name: 'Mountpoint' }));
    const rows = screen.getAllByRole('row').slice(1);
    expect(within(rows[0]).getByRole('button').textContent).toBe('BASE2');
    await user.type(screen.getByRole('textbox', { name: 'Search mountpoints' }), 'jpn');
    expect(screen.queryByRole('button', { name: 'BASE2' })).toBeNull();
    expect(count()).toBe('1 of 2');
  });

  it('shows the first rows only of a large table, and search reaches the rest', async () => {
    reply = () => Response.json(Array.from({ length: 450 }, (_, i) => entry(`M${i}`)));
    const user = userEvent.setup();
    renderWithMantine(<Harness initial="caster.test" />);
    await user.click(browse());
    await screen.findByRole('button', { name: 'M0' });
    expect(screen.getAllByRole('row')).toHaveLength(201);
    expect(count()).toContain('First 200 of 450');
    await user.type(screen.getByRole('textbox', { name: 'Search mountpoints' }), 'm449');
    expect(screen.getByRole('button', { name: 'M449' })).toBeTruthy();
  });

  it('shows the reason of a failure and can retry', async () => {
    const ok = reply;
    reply = () => Response.json({ detail: 'The caster answered HTTP 500' }, { status: 502 });
    const user = userEvent.setup();
    renderWithMantine(<Harness initial="caster.test" />);
    await user.click(browse());
    await screen.findByText('The caster answered HTTP 500');
    reply = ok;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByRole('button', { name: 'VRS1' });
  });

  it('never sends a masked password, and keeps the mask in the path', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Harness initial="me:***@caster.test/OLD" />);
    await user.click(browse());
    await user.click(await screen.findByRole('button', { name: 'VRS1' }));
    expect(posts[0].body).toMatchObject({ user: '', password: '' });
    expect(path()).toBe('me:***@caster.test/VRS1');
  });

  it('needs a host, and is for NTRIP clients only', () => {
    const { unmount } = renderWithMantine(<Harness initial="" />);
    expect(browse()).toHaveProperty('disabled', true);
    unmount();
    renderWithMantine(<Harness initial=":pw@caster.test/M" type="ntripsvr" />);
    expect(screen.queryByRole('button', { name: 'Browse mountpoints' })).toBeNull();
  });
});
