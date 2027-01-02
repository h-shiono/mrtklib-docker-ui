import type { ComponentProps } from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { notifications } from '@mantine/notifications';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithMantine } from '../../../test/render';
import type { DownloadHistoryEntry, DownloadJob } from '../../../utils/downloadResult';
import type { CredentialsMap, CredentialStatus, DownloaderStatus, DownloadSource } from './api';
import { DownloaderPanel } from './DownloaderPanel';
import type { StationsMap } from './StationsMap';

// Leaflet needs a canvas, which jsdom lacks. In its place: a button for each
// station, and one that stands for a click on the map next to AAAA00FRA.
vi.mock('./StationsMap', () => ({
  StationsMap: ({ stations, selected, position, focus, onToggle, onPick }: ComponentProps<typeof StationsMap>) => (
    <div data-testid="map" data-selected={selected.join()} data-position={JSON.stringify(position)} data-focus={JSON.stringify(focus)}>
      {stations.map((s) => <button key={s.id} onClick={() => onToggle(s.id)}>map {s.id}</button>)}
      <button onClick={() => onPick({ lat: 45.1, lon: 6 })}>map click</button>
    </div>
  ),
}));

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
let stationList: (url: string) => Response | Promise<Response>;
let networkList: () => Response;
let stationUrls: string[];
let filePosition: () => Response;

const NETWORK = {
  region: 'worldwide', about: 'https://world.test/', terms: null, notice: null,
  first_year: 1991, days_ago: 3, delay_s: 0, max_files: 1000, id_length: 9, account: null, station_navigation: false,
};
const NETWORKS = [
  { ...NETWORK, id: 'world', name: 'World' },
  {
    ...NETWORK, id: 'alps', name: 'Alps', terms: 'https://alps.test/terms', notice: 'Name Alps as the source.',
    first_year: 2022, days_ago: 2, delay_s: 9, max_files: 100,
  },
  { ...NETWORK, id: 'geonet', name: 'GEONET', first_year: 1994, days_ago: 2, id_length: 4, account: 'gsi', station_navigation: true },
];
const STATIONS = [
  { id: 'AAAA00FRA', name: 'PEAK', detail: '', note: '', lat: 45, lon: 6, height: 1000 },
  { id: 'AAAB00FRA', name: 'LAKE', detail: '', note: '', lat: 46, lon: 6, height: 400 },
  { id: 'BBBB00ITA', name: '', detail: '', note: 'no recent data', lat: 46, lon: 7, height: 500 },
];
const GEONET_STATIONS = [
  { id: '0200', name: '山', detail: '北県 950200', note: '', lat: 37, lon: 140, height: null },
  { id: 'S001', name: 'S川', detail: '南県 07S001', note: '', lat: null, lon: null, height: null },
];

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2027-01-02T04:00:00Z'), shouldAdvanceTime: true });
  status = { jobs: [], files: [] };
  posts = [];
  stationList = (url) => Response.json(url.includes('geonet') ? GEONET_STATIONS : STATIONS);
  networkList = () => Response.json(NETWORKS);
  stationUrls = [];
  filePosition = () => Response.json({ lat: 46, lon: 7.01 });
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
    if (url.startsWith('/api/downloader/cors/position')) return filePosition();
    if (url === '/api/downloader/cors/networks') return networkList();
    if (url.endsWith('/stations')) {
      stationUrls.push(url);
      return stationList(url);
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

  const settle = () => act(() => vi.advanceTimersByTimeAsync(0));
  async function openNetwork(name: string, gsi: CredentialStatus = unset) {
    renderPanel('cors', { earthdata: env, gsi });
    await settle();
    pick('cors', 'Network', name);
    await act(() => vi.advanceTimersByTimeAsync(0));
  }
  /** Choose from the list what a search finds. */
  function pickStation(text: string, id: string) {
    const input = form('cors').getByLabelText('Stations', { selector: 'input' });
    fireEvent.click(input);
    fireEvent.change(input, { target: { value: text } });
    const list = document.getElementById(input.getAttribute('aria-controls')!)!;
    fireEvent.click(within(list).getByRole('option', { name: new RegExp(`^${id}`) }));
  }
  const chosenStations = () =>
    [...document.querySelectorAll('.mantine-TagsInput-pill')].map((pill) => pill.textContent);
  function typeStation(text: string) {
    const input = form('cors').getByLabelText('Stations', { selector: 'input' });
    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyDown(input, { key: 'Enter' });
  }

  it('opens GEONET first, with its stations and navigation data of each', async () => {
    renderPanel('cors');
    await settle();
    expect(stationUrls).toEqual(['/api/downloader/cors/networks/geonet/stations']);
    expect(form('cors').queryByLabelText('Start session')).toBeNull();
    pickStation('950200', '0200');
    pickStation('ｓ川', 'S001');
    typeStation('9999'); // not in the list
    change('cors', 'Start date', '2026/12/16');
    expect(form('cors').getByLabelText('End day of year')).toHaveValue('DoY 350');
    change('cors', 'End day of year', '351');
    fireEvent.click(form('cors').getByRole('checkbox'));
    expect(form('cors').getByText('6 files to download')).toBeInTheDocument();
    fireEvent.click(form('cors').getByRole('checkbox'));
    expect(form('cors').getByText('12 files to download')).toBeInTheDocument();
    await start('cors');
    expect(posts[0]).toEqual({
      url: '/api/downloader/cors',
      body: {
        network: 'geonet', stations: ['0200', 'S001', '9999'], navigation: true,
        start: '2026-12-16', end: '2026-12-17', dest_dir: '/workspace/downloads/cors/geonet',
      },
    });
  });

  it('asks for the account of the network', async () => {
    await openNetwork('GEONET');
    pickStation('0200', '0200');
    expect(chosenStations()).toEqual(['0200']);
    expect(form('cors').getByText('Credentials required')).toBeInTheDocument();
    expect(form('cors').getByRole('button', { name: 'Download' })).toBeDisabled();
  });

  it('can ask for the networks again', async () => {
    networkList = () => Response.json({ detail: 'broken' }, { status: 500 });
    renderPanel('cors');
    await settle();
    expect(form('cors').getByText(/Could not read the networks: broken/)).toBeInTheDocument();
    networkList = () => Response.json(NETWORKS);
    fireEvent.click(form('cors').getByRole('button', { name: 'Try again' }));
    await settle();
    expect(form('cors').getByLabelText('Network', { selector: 'input' })).toHaveValue('GEONET');
  });

  it('reads no station list before the form is opened', async () => {
    const panel = renderPanel('igs');
    await settle();
    expect(stationUrls).toEqual([]);
    panel.show('cors');
    await settle();
    expect(stationUrls).toHaveLength(1);
  });

  it('downloads several stations of a network without an account', async () => {
    await openNetwork('Alps');
    expect(form('cors').queryByText('Credentials required')).toBeNull();
    expect(form('cors').getByRole('button', { name: 'Download' })).toBeDisabled();
    pickStation('lake', 'AAAB00FRA');
    pickStation('BBBB', 'BBBB00ITA');
    typeStation('ZZZZ00FRA'); // not in the list
    change('cors', 'End date', '2027/01/01');
    expect(form('cors').getByText('8 files to download')).toBeInTheDocument();
    fireEvent.click(form('cors').getByRole('checkbox'));
    expect(form('cors').getByText('6 files to download')).toBeInTheDocument();
    await start('cors');
    expect(posts[0]).toEqual({
      url: '/api/downloader/cors',
      body: {
        network: 'alps', stations: ['AAAB00FRA', 'BBBB00ITA', 'ZZZZ00FRA'], navigation: false,
        start: '2026-12-31', end: '2027-01-01', dest_dir: '/workspace/downloads/cors/alps',
      },
    });
  });

  it('shows the terms of a network and keeps to its limit', async () => {
    await openNetwork('Alps');
    expect(form('cors').getByRole('link', { name: 'Terms and conditions' })).toHaveAttribute('href', 'https://alps.test/terms');
    expect(form('cors').getByText(/Name Alps as the source\./)).toHaveTextContent('one file every 9 s');
    typeStation('ZZZZ00FRA');
    change('cors', 'Start date', '2026/11/12'); // 50 days, 2 files each
    change('cors', 'End date', '2026/12/31');
    expect(form('cors').getByText('100 files to download')).toBeInTheDocument();
    expect(form('cors').getByRole('button', { name: 'Download' })).toBeEnabled();
    change('cors', 'End date', '2027/01/01');
    expect(form('cors').getByText('102 files to download, at most 100 at once')).toBeInTheDocument();
    expect(form('cors').getByRole('button', { name: 'Download' })).toBeDisabled();
  });

  it('keeps what was entered for each network', async () => {
    await openNetwork('Alps');
    pickStation('lake', 'AAAB00FRA');
    pick('cors', 'Network', 'World');
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(chosenStations()).toEqual([]);
    expect(form('cors').getByLabelText('Start date')).toHaveValue('2026/12/30');
    pick('cors', 'Network', 'Alps');
    expect(chosenStations()).toEqual(['AAAB00FRA']);
    expect(form('cors').getByLabelText('Start date')).toHaveValue('2026/12/31');
  });

  it.each([
    ['World', 'ZZZZ00FRA', '1991-01-01'], ['Alps', 'ZZZZ00FRA', '2026-12-31'], ['GEONET', '9999', '2026-12-31'],
  ])('limits the years to those of the network: %s', async (name, station, day) => {
    await openNetwork(name, env);
    typeStation(station);
    change('cors', 'Start date', '1991/01/01');
    await start('cors');
    expect(posts[0].body.start).toBe(day);
  });

  it('says that the station list is still being read', async () => {
    stationList = () => new Promise<Response>(() => {});
    await openNetwork('Alps');
    expect(form('cors').getByPlaceholderText('Reading the station list…')).toBeInTheDocument();
    typeStation('lake');
    expect(form('cors').getByText(/still being read/)).toBeInTheDocument();
  });

  it('takes typed station IDs when the list cannot be read', async () => {
    stationList = () => Response.json({ detail: 'Could not read the station list: HTTP 503' }, { status: 502 });
    await openNetwork('Alps');
    expect(form('cors').getByText(/Could not read the station list: HTTP 503/)).toBeInTheDocument();
    typeStation('lake');
    expect(form('cors').getByText(/"lake" is not one station/)).toBeInTheDocument();
    expect(form('cors').getByRole('button', { name: 'Download' })).toBeDisabled();
    typeStation('aaab00fra');
    expect(form('cors').getByRole('button', { name: 'Download' })).toBeEnabled();
    stationList = () => Response.json(STATIONS);
    fireEvent.click(form('cors').getByRole('button', { name: 'try again' }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(form('cors').queryByText(/Could not read/)).toBeNull();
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

  it('keeps what was entered while another source or tool is open', async () => {
    const panel = renderPanel('cors');
    await act(() => vi.advanceTimersByTimeAsync(0));
    change('cors', 'Destination directory', '/workspace/a');
    panel.show('igs');
    expect(screen.getByTestId('download-form-cors')).not.toBeVisible();
    panel.show(null);
    panel.show('cors');
    expect(screen.getByTestId('download-form-cors')).toBeVisible();
    expect(form('cors').getByLabelText('Destination directory')).toHaveValue('/workspace/a');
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

describe('Nearby stations', () => {
  const dialog = () => within(screen.getByRole('dialog', { name: /^Nearby stations/ }));
  const settle = () => act(() => vi.advanceTimersByTimeAsync(0));
  /** IDs and distances, as listed. */
  const listed = () => within(dialog().getByRole('group', { name: 'Stations by distance' }))
    .queryAllByRole('checkbox').map((box) => (box as HTMLInputElement).labels![0].textContent);
  const chosen = () => [...document.querySelectorAll('.mantine-TagsInput-pill')].map((pill) => pill.textContent);
  const click = (name: string | RegExp) => fireEvent.click(dialog().getByRole('button', { name }));
  const map = () => dialog().getByTestId('map').dataset;
  function enter(lat: string, lon: string) {
    fireEvent.change(dialog().getByLabelText('Latitude'), { target: { value: lat } });
    fireEvent.change(dialog().getByLabelText('Longitude'), { target: { value: lon } });
    fireEvent.keyDown(dialog().getByLabelText('Longitude'), { key: 'Enter' });
  }
  async function open(network = 'World') {
    pick('cors', 'Network', network);
    await settle();
    fireEvent.click(form('cors').getByRole('button', { name: 'Find nearby' }));
  }
  function browser(answer: (ok: PositionCallback, fail: PositionErrorCallback) => void, secure = true) {
    vi.stubGlobal('isSecureContext', secure);
    vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition: answer } });
  }
  const at = (latitude: number, longitude: number, accuracy: number) =>
    ({ coords: { latitude, longitude, accuracy } }) as GeolocationPosition;

  beforeEach(async () => {
    renderPanel('cors');
    await settle();
  });

  it('lists the nearest first and adds what was chosen to the form', async () => {
    await open();
    expect(listed()).toEqual([]);
    enter('46', '7');
    expect(listed()).toEqual(['BBBB00ITAno recent data< 1 km', 'AAAB00FRALAKE77 km', 'AAAA00FRAPEAK136 km']);
    fireEvent.click(dialog().getByRole('checkbox', { name: /^BBBB/ }));
    click('map AAAA00FRA');
    expect(map().selected).toBe('BBBB00ITA,AAAA00FRA');
    expect(dialog().getByText(/^2 stations chosen/)).toHaveTextContent('2 stations chosen: BBBB00ITA, AAAA00FRA');
    expect(dialog().getByRole('checkbox', { name: /^AAAA/ })).toBeChecked();
    expect(chosen()).toEqual([]);
    click('Apply');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(chosen()).toEqual(['BBBB00ITA', 'AAAA00FRA']);
  });

  it('keeps IDs that are not in the list, and changes nothing on Cancel', async () => {
    pick('cors', 'Network', 'World');
    await settle();
    const input = form('cors').getByLabelText('Stations', { selector: 'input' });
    fireEvent.change(input, { target: { value: 'ZZZZ00XXX' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await open();
    enter('46', '7');
    expect(listed()[0]).toBe('ZZZZ00XXX');
    click('map AAAA00FRA');
    click('Cancel');
    expect(chosen()).toEqual(['ZZZZ00XXX']);
    await open();
    click('map AAAA00FRA');
    click('Apply');
    expect(chosen()).toEqual(['ZZZZ00XXX', 'AAAA00FRA']);
  });

  it('takes the position from a click on the map, for all networks', async () => {
    await open();
    click('map click');
    expect(listed()[0]).toBe('AAAA00FRAPEAK11 km');
    expect(dialog().getByLabelText('Latitude')).toHaveValue('45.1000');
    expect(map().focus).toBe('null'); // the map stays where it is
    click('Cancel');
    await open('GEONET');
    expect(map().position).toBe('{"lat":45.1,"lon":6}');
    // S001 has no position
    expect(listed()).toHaveLength(1);
  });

  it('refuses a position that is not in degrees', async () => {
    await open();
    enter('91', '7');
    expect(dialog().getByText(/decimal degrees/)).toBeInTheDocument();
    expect(listed()).toEqual([]);
    fireEvent.paste(dialog().getByLabelText('Latitude'), { clipboardData: { getData: () => '46.0, 7.0' } });
    expect(listed()).toHaveLength(3);
    expect(dialog().queryByText(/decimal degrees/)).toBeNull();
    enter('', '');
    expect(listed()).toEqual([]);
  });

  it('uses the location of the browser without sending it', async () => {
    browser((ok) => ok(at(45, 6.001, 1500)));
    await open();
    click('Use current location');
    await settle();
    expect(listed()[0]).toBe('AAAA00FRAPEAK< 1 km');
    expect(dialog().getByText(/to about 2 km/)).toBeInTheDocument();
    expect(JSON.parse(map().focus!)).toEqual({ lat: 45, lon: 6.001, accuracy: 1500 });
    const requests = JSON.stringify(vi.mocked(fetch).mock.calls);
    expect(requests).not.toContain('6.001');
    expect(JSON.stringify({ ...localStorage })).not.toContain('6.001');
  });

  it('says why there is no location', async () => {
    browser((_, fail) => fail({ code: 1 } as GeolocationPositionError));
    await open();
    click('Use current location');
    await settle();
    expect(dialog().getByText(/was not allowed/)).toBeInTheDocument();
    expect(dialog().getByRole('button', { name: 'Use current location' })).toBeEnabled();
  });

  it('has no location on a page without HTTPS', async () => {
    browser(() => {}, false);
    await open();
    expect(dialog().getByRole('button', { name: 'Use current location' })).toBeDisabled();
    expect(dialog().getByText(/localhost or over HTTPS/)).toBeInTheDocument();
  });

  it('drops a location that comes after another position', async () => {
    let late: PositionCallback = () => {};
    browser((ok) => { late = ok; });
    await open();
    click('Use current location');
    click('map click');
    late(at(0, 0, 10));
    await settle();
    expect(map().position).toBe('{"lat":45.1,"lon":6}');
  });

  it('reads the position of an observation file', async () => {
    await open();
    click('From observation file');
    const files = within(screen.getByRole('dialog', { name: 'Select an observation file' }));
    await settle();
    fireEvent.click(await files.findByText('x.l6'));
    fireEvent.click(files.getByRole('button', { name: /select/i }));
    await settle();
    expect(listed()[0]).toBe('BBBB00ITAno recent data< 1 km');
    expect(dialog().getByText('From x.l6.')).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toContain('/api/downloader/cors/position?path=%2Fworkspace%2Fx.l6');

    filePosition = () => Response.json({ detail: 'Not a RINEX observation file' }, { status: 400 });
    click('From observation file');
    await settle();
    const again = within(screen.getByRole('dialog', { name: 'Select an observation file' }));
    fireEvent.click(await again.findByText('x.l6'));
    fireEvent.click(again.getByRole('button', { name: /select/i }));
    await settle();
    expect(dialog().getByText('Not a RINEX observation file')).toBeInTheDocument();
    expect(listed()[0]).toBe('BBBB00ITAno recent data< 1 km');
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
