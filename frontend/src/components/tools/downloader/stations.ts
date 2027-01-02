import type { CorsStation } from './api';

/** Full-width and half-width forms, and upper and lower case, are the same.
 *  The backend normalises the lists (NFKC) in the same way. */
const normalize = (text: string) => text.normalize('NFKC').trim().toUpperCase();

/** How well a station fits, 0 is best; null if it does not. */
function rank({ id, name, detail }: CorsStation, query: string): number | null {
  const upperName = name.toUpperCase();
  if (id.startsWith(query) || upperName === query) return 0;
  if (upperName.startsWith(query)) return 1;
  if (id.includes(query) || upperName.includes(query)) return 2;
  return detail.toUpperCase().includes(query) ? 3 : null;
}

/** Stations with the text in the ID, the name or the detail (prefecture and
 *  full number of GEONET), the best fit first. */
export function searchStations(stations: CorsStation[], text: string): CorsStation[] {
  const query = normalize(text);
  if (!query) return stations;
  return stations
    .map((station) => ({ station, fit: rank(station, query) }))
    .filter((found) => found.fit !== null)
    .sort((a, b) => a.fit! - b.fit!)
    .map((found) => found.station);
}

/**
 * The station ID meant by what was typed, or null. A complete ID is taken as it
 * is: the archives have a few stations that the lists do not.
 */
export function resolveStation(stations: CorsStation[], text: string, idLength: number): string | null {
  const query = normalize(text);
  if (query.length === idLength && /^[A-Z0-9]+$/.test(query)) return query;
  if (!query) return null;
  const matches = stations.filter((s) =>
    s.id.startsWith(query)
    || s.name.toUpperCase() === query
    || s.detail.toUpperCase().split(' ').includes(query));
  return matches.length === 1 ? matches[0].id : null;
}
