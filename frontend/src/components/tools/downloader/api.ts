import { useCallback, useEffect, useState } from 'react';
import { notifications } from '@mantine/notifications';
import { summarizeDownload, type DownloadHistoryEntry } from '../../../utils/downloadResult';

export const API_BASE = '/api/downloader';

export type CredentialService = 'earthdata' | 'gsi';

export interface CredentialStatus {
  configured: boolean;
  /** Where the credentials in use come from. */
  source: 'netrc' | 'env' | 'stored' | null;
  /** Saved in the UI, even if `.netrc` or the environment override it. */
  stored: boolean;
}

export type CredentialsMap = Record<CredentialService, CredentialStatus>;

/** Sources of the Downloader, each an item of the Tools sidebar. */
export type DownloadSource = 'cors' | 'igs' | 'qzss';

/** Which accounts are set. `null` until the backend has answered. */
export function useDownloadCredentials() {
  const [credentials, setCredentials] = useState<CredentialsMap | null>(null);
  const refresh = useCallback((): Promise<void> =>
    fetch(`${API_BASE}/credentials`)
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((data: CredentialsMap | null) => { if (data) setCredentials(data); })
      .catch(() => {}), // the header reports a lost API
  []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return { credentials, refresh };
}

/** The backend's reason for refusing a request. */
export async function errorDetail(resp: Response): Promise<string> {
  const body = await resp.json().catch(() => null);
  return typeof body?.detail === 'string' ? body.detail : `HTTP ${resp.status}`;
}

export interface DownloadRequest {
  /** Names the download in the notification. */
  label: string;
  path: string;
  body?: Record<string, unknown>;
}

/** Run one download request and tell the user how it ended. */
export async function requestDownload({ label, path, body }: DownloadRequest): Promise<void> {
  try {
    const resp = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (resp.ok) {
      const result: DownloadHistoryEntry | DownloadHistoryEntry[] = await resp.json();
      notifications.show(summarizeDownload(label, Array.isArray(result) ? result : [result]));
    } else {
      notifications.show({ title: `${label}: download failed`, message: await errorDetail(resp), color: 'red' });
    }
  } catch (e) {
    notifications.show({ title: 'Network error', message: String(e), color: 'red' });
  }
}
