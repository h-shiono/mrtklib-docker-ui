/**
 * API client for mrtk relay endpoints
 */
import { apiErrorMessage } from '../utils/apiError';

const API_BASE = '/api/mrtk-relay';

export interface ProcessStatus {
  id: string;
  command: string;
  state: 'idle' | 'starting' | 'running' | 'stopping' | 'stopped' | 'error';
  pid: number | null;
  return_code: number | null;
  started_at: string | null;
  stopped_at: string | null;
  error_message: string | null;
  /** Command line arguments, with credentials masked */
  args: string[];
  /** Browser serial input: what the page shows /browser/ingest (start only) */
  browser_token?: string | null;
}

/** A relay started from the Stream Relay view, with its recent log */
export interface RelayStreamInfo extends ProcessStatus {
  name: string;
  log: string[];
}

export interface StartRequest {
  args?: string[];
  process_id?: string;
  /** Stream name, returned by listStreams() after a page reload */
  name?: string;
  /** Browser serial input (#136): the name of the port the page opened; the
   *  server provides the relay's input. */
  browser_input?: string;
}

/** Where the page sends the bytes of a Browser serial stream. */
export function browserIngestUrl(processId: string, token: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const query = new URLSearchParams({ process_id: processId, token });
  return `${protocol}//${window.location.host}${API_BASE}/browser/ingest?${query}`;
}

export interface StopRequest {
  process_id: string;
  timeout?: number;
}

async function handleResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: response.statusText }));
    throw new Error(apiErrorMessage(error, 'API request failed'));
  }
  return response.json();
}

/**
 * Start relay process
 */
export async function startRelay(request: StartRequest = {}): Promise<ProcessStatus> {
  const response = await fetch(`${API_BASE}/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  return handleResponse<ProcessStatus>(response);
}

/**
 * Stop relay process
 */
export async function stopRelay(request: StopRequest): Promise<ProcessStatus> {
  const response = await fetch(`${API_BASE}/stop`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  return handleResponse<ProcessStatus>(response);
}

/**
 * Get process status
 */
export async function getRelayStatus(processId: string): Promise<ProcessStatus> {
  const response = await fetch(`${API_BASE}/status/${processId}`);
  return handleResponse<ProcessStatus>(response);
}

/**
 * List all processes
 */
export async function listProcesses(): Promise<ProcessStatus[]> {
  const response = await fetch(`${API_BASE}/processes`);
  return handleResponse<ProcessStatus[]>(response);
}

/**
 * List the relays started from the Stream Relay view, running or recently ended
 */
export async function listStreams(): Promise<RelayStreamInfo[]> {
  const response = await fetch(`${API_BASE}/streams`);
  return handleResponse<RelayStreamInfo[]>(response);
}

/**
 * Run test (mrtk relay with no args)
 */
export async function testRelay(): Promise<ProcessStatus> {
  const response = await fetch(`${API_BASE}/test`, { method: 'POST' });
  return handleResponse<ProcessStatus>(response);
}
