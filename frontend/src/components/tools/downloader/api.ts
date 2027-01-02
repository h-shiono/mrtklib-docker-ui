import { useCallback, useEffect, useState } from 'react';
import { notifications } from '@mantine/notifications';
import { apiErrorMessage } from '../../../utils/apiError';
import type { DownloadHistoryEntry, DownloadJob } from '../../../utils/downloadResult';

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
  return apiErrorMessage(await resp.json().catch(() => null), `HTTP ${resp.status}`);
}

/** MAX_FILES in api/downloader.py */
export const MAX_FILES = 1000;

export interface DownloadRequest {
  path: string;
  body?: Record<string, unknown>;
}

export interface DownloaderStatus {
  /** Newest first. */
  jobs: DownloadJob[];
  files: DownloadHistoryEntry[];
}

async function post<T>(title: string, path: string, body?: Record<string, unknown>): Promise<T | null> {
  try {
    const resp = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (resp.ok) return await resp.json();
    notifications.show({ title, message: await errorDetail(resp), color: 'red' });
  } catch (e) {
    notifications.show({ title: 'Network error', message: String(e), color: 'red' });
  }
  return null;
}

/** Start a download in the backend. `null` if it was refused; the user is told. */
export const startDownload = ({ path, body }: DownloadRequest) =>
  post<DownloadJob>('Download not started', path, body);

export const cancelDownload = (id: string) =>
  post<DownloadJob>('Could not cancel the download', `/jobs/${id}/cancel`);

/** A CORS network, as services/cors_networks.toml defines it. */
export interface CorsNetwork {
  id: string;
  name: string;
  region: string;
  /** Page of the network. */
  about: string;
  terms: string | null;
  /** What users must know of the terms. */
  notice: string | null;
  first_year: number;
  /** A day this long ago is usually complete. */
  days_ago: number;
  /** Seconds between two requests to the archive. */
  delay_s: number;
  /** Of one download. */
  max_files: number;
  /** Characters of a station ID. */
  id_length: number;
  /** The account the archive needs. */
  account: 'gsi' | null;
  /** Each station has navigation files; otherwise there is one a day for all. */
  station_navigation: boolean;
}

export interface CorsStation {
  /** E.g. `ABMF00GLP`, GEONET `0200`. */
  id: string;
  /** Empty if the network's list has none. */
  name: string;
  /** More to find it by: GEONET has the prefecture and the full number. */
  detail: string;
  /** Shown, not searched: an IGS station without recent data. */
  note: string;
  /** Null for a station whose list gives no position. */
  lat: number | null;
  lon: number | null;
  height: number | null;
}

async function get<T>(path: string): Promise<T> {
  const resp = await fetch(`${API_BASE}${path}`);
  if (!resp.ok) throw new Error(await errorDetail(resp));
  return resp.json();
}

export const fetchNetworks = () => get<CorsNetwork[]>('/cors/networks');
export const fetchStations = (network: string) => get<CorsStation[]>(`/cors/networks/${network}/stations`);

/** Approximate position in the header of an observation file. */
export const fetchObservationPosition = (path: string) =>
  get<{ lat: number; lon: number }>(`/cors/position?path=${encodeURIComponent(path)}`);
