import type { Mountpoint } from '../api/ntrip';

export type SortKey = 'mountpoint' | 'identifier' | 'format' | 'nav_system' | 'country' | 'bitrate';

export interface Sort {
  key: SortKey;
  descending: boolean;
}

/** The entries that hold every word of `query`, in any field shown. */
export function searchMountpoints(list: Mountpoint[], query: string): Mountpoint[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((m) => {
    const text = [m.mountpoint, m.identifier, m.format, m.format_details, m.nav_system, m.network, m.country]
      .join('\n').toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** Sorted copy; entries without the value come last in both directions. */
export function sortMountpoints(list: Mountpoint[], { key, descending }: Sort): Mountpoint[] {
  const sign = descending ? -1 : 1;
  return [...list].sort((a, b) => {
    const x = a[key];
    const y = b[key];
    const missing = Number(x === '' || x === null) - Number(y === '' || y === null);
    if (missing) return missing;
    if (typeof x === 'number' && typeof y === 'number') return sign * (x - y);
    return sign * String(x).localeCompare(String(y), 'en', { numeric: true, sensitivity: 'base' });
  });
}

export function authenticationLabel(code: string): string {
  return { N: 'None', B: 'Basic', D: 'Digest' }[code] ?? code;
}
