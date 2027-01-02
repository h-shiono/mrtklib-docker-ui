import type { CorsStation } from './api';

/** In degrees. Kept in the page only: never stored or sent to the backend. */
export interface Position {
  lat: number;
  lon: number;
  /** Radius in metres the browser gives with its estimate. */
  accuracy?: number;
}

export interface NearStation {
  station: CorsStation;
  /** Null without a position of the station or to measure from. */
  km: number | null;
}

/** Degrees in a field, or null if it is not a number up to ±max. */
export function parseDegrees(text: string, max: 90 | 180): number | null {
  const value = text.trim();
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(value)) return null;
  return Math.abs(Number(value)) <= max ? Number(value) : null;
}

/** Both fields from a pasted "latitude, longitude", as map sites copy it. */
export function splitPair(text: string): [string, string] | null {
  const parts = text.trim().split(/\s*,\s*|\s+/);
  return parts.length === 2 ? [parts[0], parts[1]] : null;
}

const EARTH_RADIUS_KM = 6371;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle distance on a sphere, good to 0.5 %. */
export function distanceKm(a: Position, b: Position): number {
  const h = Math.sin(radians(b.lat - a.lat) / 2) ** 2
    + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(radians(b.lon - a.lon) / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Whole kilometres: GEONET positions are good to about 1 km only. */
export const formatKm = (km: number) => (km < 1 ? '< 1 km' : `${Math.round(km)} km`);

/** A station that can be on the map. */
export type LocatedStation = CorsStation & { lat: number; lon: number };

export const isLocated = (s: CorsStation): s is LocatedStation => s.lat !== null && s.lon !== null;

/** Stations with a position, the nearest first. */
export function byDistance(stations: CorsStation[], from: Position): { station: LocatedStation; km: number }[] {
  return stations
    .filter(isLocated)
    .map((station) => ({ station, km: distanceKm(from, station) }))
    .sort((a, b) => a.km - b.km);
}

/** Why the browser would not give its location, or null if it may. */
export function locationBlocked(): string | null {
  if (!window.isSecureContext) return 'Browsers give the location only to a page on localhost or over HTTPS.';
  return navigator.geolocation ? null : 'This browser cannot give a location.';
}

// GeolocationPositionError.code
const LOCATION_ERRORS: Record<number, string> = {
  1: 'The browser was not allowed to give the location.',
  2: 'The browser could not find the location.',
  3: 'The browser took too long to find the location.',
};

/** The browser asks the user first. */
export function currentPosition(): Promise<Position> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy }),
      ({ code }) => reject(new Error(LOCATION_ERRORS[code] ?? LOCATION_ERRORS[2])),
      { timeout: 15_000, maximumAge: 60_000 },
    );
  });
}
