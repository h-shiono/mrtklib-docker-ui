import { describe, expect, it } from 'vitest';
import type { Mountpoint } from '../api/ntrip';
import { authenticationLabel, searchMountpoints, sortMountpoints } from './sourceTable';

const entry = (mountpoint: string, extra: Partial<Mountpoint> = {}): Mountpoint => ({
  mountpoint, identifier: '', format: '', format_details: '', nav_system: '', network: '', country: '',
  lat: null, lon: null, nmea: false, authentication: 'N', bitrate: null, ...extra,
});
const LIST = [
  entry('B10', { country: 'JPN', format: 'RTCM 3.2', bitrate: 9600 }),
  entry('b2', { country: 'FRA', format: 'RTCM 3.3', bitrate: 800 }),
  entry('A1', { identifier: 'Tokyo' }),
];
const names = (list: Mountpoint[]) => list.map((m) => m.mountpoint);

describe('searchMountpoints', () => {
  it('needs every word, in any field and case', () => {
    expect(names(searchMountpoints(LIST, 'rtcm jpn'))).toEqual(['B10']);
    expect(names(searchMountpoints(LIST, ' TOKYO '))).toEqual(['A1']);
    expect(searchMountpoints(LIST, 'rtcm tokyo')).toEqual([]);
    expect(searchMountpoints(LIST, '  ')).toBe(LIST);
  });
});

describe('sortMountpoints', () => {
  it('sorts names by their numbers and leaves the list as it is', () => {
    expect(names(sortMountpoints(LIST, { key: 'mountpoint', descending: false }))).toEqual(['A1', 'b2', 'B10']);
    expect(names(LIST)).toEqual(['B10', 'b2', 'A1']);
  });

  it('puts entries without the value last in both directions', () => {
    expect(names(sortMountpoints(LIST, { key: 'bitrate', descending: false }))).toEqual(['b2', 'B10', 'A1']);
    expect(names(sortMountpoints(LIST, { key: 'bitrate', descending: true }))).toEqual(['B10', 'b2', 'A1']);
    expect(names(sortMountpoints(LIST, { key: 'country', descending: true }))).toEqual(['B10', 'b2', 'A1']);
  });
});

it('authenticationLabel names the known codes and keeps others', () => {
  expect(['N', 'B', 'D', 'X', ''].map(authenticationLabel)).toEqual(['None', 'Basic', 'Digest', 'X', '']);
});
