import type { CorsStation } from './api';

const STATION_ID = /^[A-Z0-9]{9}$/;

/** Stations whose ID starts with the text, then those with it elsewhere in the ID or the name. */
export function searchStations(stations: CorsStation[], text: string): CorsStation[] {
  const query = text.trim().toUpperCase();
  if (!query) return stations;
  const starts = stations.filter((s) => s.id.startsWith(query));
  const others = stations.filter((s) =>
    !s.id.startsWith(query) && (s.id.includes(query) || s.name.toUpperCase().includes(query)));
  return [...starts, ...others];
}

/**
 * The station ID meant by what was typed, or null. A complete ID is taken as it
 * is: the archives have a few stations that the lists do not.
 */
export function resolveStation(stations: CorsStation[], text: string): string | null {
  const query = text.trim().toUpperCase();
  if (STATION_ID.test(query)) return query;
  if (!query) return null;
  const matches = stations.filter((s) => s.id.startsWith(query) || s.name.toUpperCase() === query);
  return matches.length === 1 ? matches[0].id : null;
}
