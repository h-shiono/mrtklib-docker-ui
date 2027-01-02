import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { notifications } from '@mantine/notifications';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithMantine } from '../../../test/render';
import type { CredentialStatus } from './api';
import { CredentialsPanel } from './CredentialsPanel';

const unset: CredentialStatus = { configured: false, source: null, stored: false };
const stored: CredentialStatus = { configured: true, source: 'stored', stored: true };

const requests: { url: string; method: string; body: unknown }[] = [];

beforeEach(() => {
  requests.length = 0;
  vi.spyOn(notifications, 'show').mockReturnValue('id');
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    requests.push({ url, method: init.method!, body: init.body ? JSON.parse(init.body as string) : null });
    return Response.json({ ok: true });
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderEarthdata(earthdata: CredentialStatus) {
  const onChanged = vi.fn(async () => {});
  renderWithMantine(<CredentialsPanel credentials={{ earthdata, gsi: unset }} onChanged={onChanged} />);
  return { onChanged, section: within(screen.getByLabelText('NASA Earthdata')) };
}

function enter(section: ReturnType<typeof within>) {
  fireEvent.change(section.getByLabelText('Username'), { target: { value: 'alice' } });
  fireEvent.change(section.getByLabelText('Password'), { target: { value: 'pw' } });
}

describe('CredentialsPanel', () => {
  it('saves new credentials and has nothing to delete', async () => {
    const { onChanged, section } = renderEarthdata(unset);
    expect(section.queryByRole('button', { name: 'Delete saved' })).toBeNull();
    expect(section.getByRole('button', { name: 'Save' })).toBeDisabled();
    enter(section);
    fireEvent.click(section.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
    expect(requests).toEqual([
      { url: '/api/downloader/credentials/earthdata', method: 'POST', body: { username: 'alice', password: 'pw' } },
    ]);
    expect(section.getByLabelText('Password')).toHaveValue('');
  });

  it('replaces or deletes saved credentials', async () => {
    const { onChanged, section } = renderEarthdata(stored);
    enter(section);
    fireEvent.click(section.getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    fireEvent.click(section.getByRole('button', { name: 'Delete saved' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
    expect(requests.map((r) => r.method)).toEqual(['POST', 'DELETE']);
  });

  it.each(['netrc', 'env'] as const)('is read-only while %s is in use', (source) => {
    const { section } = renderEarthdata({ configured: true, source, stored: false });
    expect(section.queryByLabelText('Username')).toBeNull();
    expect(section.queryByRole('button')).toBeNull();
    expect(section.getByText(/takes priority/)).toHaveTextContent(source === 'netrc' ? '.netrc' : 'EARTHDATA_USER');
  });

  it('can still delete saved credentials that .netrc overrides', async () => {
    const { onChanged, section } = renderEarthdata({ configured: true, source: 'netrc', stored: true });
    expect(section.getByText(/saved ones are not used/)).toBeInTheDocument();
    fireEvent.click(section.getByRole('button', { name: 'Delete saved' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
    expect(requests[0].method).toBe('DELETE');
  });
});
