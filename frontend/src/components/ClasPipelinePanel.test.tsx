import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithMantine } from '../test/render';

// What happened, in order: the port picker must come before any request (L31).
const events: string[] = [];
const attach = vi.fn();
const close = vi.fn(async () => {});
const open = vi.fn(async () => {
  events.push('open');
  return { label: 'USB 2E19:0000, 115200 baud', attach, close };
});

vi.mock('../utils/webSerial', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/webSerial')>()),
  webSerialAvailable: () => true,
  BrowserSerialSession: { open },
}));
vi.mock('../hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../hooks')>()),
  useWebSocket: () => ({}),
}));

const { ClasPipelinePanel } = await import('./ClasPipelinePanel');

const IDLE = {
  state: 'idle', relay_state: 'idle', cssr_state: 'idle',
  started_at: null, error_message: null, bridge_port: null,
};
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe('CLAS to RTCM3: Browser serial input (#250)', () => {
  let startBody: Record<string, unknown> | null;

  beforeEach(() => {
    events.length = 0;
    startBody = null;
    attach.mockClear();
    close.mockClear();
    open.mockClear();
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/receivers')) {
        return json([{ id: 'septentrio-mosaic-g5', label: 'Septentrio mosaic-G5', default_input_baud: 115200, notes: '' }]);
      }
      if (url.endsWith('/serial-ports')) return json([]);
      if (url.endsWith('/start')) {
        events.push('start');
        startBody = JSON.parse(String(init?.body));
        return json({ ...IDLE, state: 'running', bridge_port: 9870, browser_token: 'tok' });
      }
      return json(IDLE);
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('opens the port first, starts with its label, and feeds the relay', async () => {
    renderWithMantine(<ClasPipelinePanel />);
    fireEvent.click(screen.getByRole('textbox', { name: 'Input type' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Browser serial' }));
    expect(screen.getByRole('textbox', { name: 'Baud rate' })).toHaveValue('115200 baud');

    const start = screen.getByRole('button', { name: /^Start$/ });
    expect(start).toBeEnabled();
    fireEvent.click(start);

    await waitFor(() => expect(attach).toHaveBeenCalledTimes(1));
    expect(events).toEqual(['open', 'start']);
    expect(open).toHaveBeenCalledWith('115200', expect.any(Function));
    expect(startBody).toMatchObject({ receiver_id: 'septentrio-mosaic-g5', browser_input: 'USB 2E19:0000, 115200 baud' });
    expect(startBody).not.toHaveProperty('input_device');
    const url = new URL(attach.mock.calls[0][0] as string);
    expect(url.pathname).toBe('/api/mrtk-relay/browser/ingest');
    expect(url.searchParams.get('process_id')).toBe('clas-relay');
    expect(url.searchParams.get('token')).toBe('tok');
  });

  it('a cancelled port picker starts nothing', async () => {
    open.mockImplementationOnce(async () => {
      throw new DOMException('No port selected', 'NotFoundError');
    });
    renderWithMantine(<ClasPipelinePanel />);
    fireEvent.click(screen.getByRole('textbox', { name: 'Input type' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Browser serial' }));
    fireEvent.click(screen.getByRole('button', { name: /^Start$/ }));
    await waitFor(() => expect(open).toHaveBeenCalled());
    expect(events).not.toContain('start');
    expect(screen.queryByText(/No port selected/)).toBeNull();
  });

  const startBrowser = async () => {
    fireEvent.click(screen.getByRole('textbox', { name: 'Input type' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Browser serial' }));
    fireEvent.click(screen.getByRole('button', { name: /^Start$/ }));
  };

  it('signing out (unmount) closes the port', async () => {
    const { unmount } = renderWithMantine(<ClasPipelinePanel />);
    await startBrowser();
    await waitFor(() => expect(attach).toHaveBeenCalledTimes(1));
    expect(close).not.toHaveBeenCalled();
    unmount();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('a Start that answers after sign-out closes the port and attaches nothing', async () => {
    let answer!: (r: Response) => void;
    const fetchMock = vi.mocked(fetch);
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url, init) => (
      String(url).endsWith('/start') ? new Promise<Response>((r) => { answer = r; }) : base(url, init)
    ));
    const { unmount } = renderWithMantine(<ClasPipelinePanel />);
    await startBrowser();
    await waitFor(() => expect(answer).toBeDefined());
    unmount();
    answer(json({ ...IDLE, state: 'running', bridge_port: 9870, browser_token: 'tok' }));
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(attach).not.toHaveBeenCalled();
  });
});
