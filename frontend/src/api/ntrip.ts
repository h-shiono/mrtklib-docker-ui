/**
 * API client for NTRIP casters
 */
import { apiErrorMessage } from '../utils/apiError';

/** One mountpoint of a caster's source table. */
export interface Mountpoint {
  mountpoint: string;
  identifier: string;
  format: string;
  format_details: string;
  nav_system: string;
  network: string;
  country: string;
  lat: number | null;
  lon: number | null;
  /** The caster wants the client's position (GGA), as for a VRS. */
  nmea: boolean;
  /** N: none, B: basic, D: digest; other values as the caster gives them. */
  authentication: string;
  bitrate: number | null;
}

export interface Caster {
  host: string;
  port: number;
  user: string;
  password: string;
}

/** The mountpoints of a caster. The password goes in the body, not in a URL. */
export async function readSourceTable(caster: Caster, signal?: AbortSignal): Promise<Mountpoint[]> {
  const response = await fetch('/api/ntrip/sourcetable', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(caster),
    signal,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: response.statusText }));
    throw new Error(apiErrorMessage(error, 'Could not read the source table'));
  }
  return response.json();
}
