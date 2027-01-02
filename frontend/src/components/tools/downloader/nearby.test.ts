import { describe, expect, it } from 'vitest';
import type { CorsStation } from './api';
import { byDistance, distanceKm, formatKm, parseDegrees, splitPair } from './nearby';

describe('nearby stations', () => {
  it.each([
    [{ lat: 0, lon: 0 }, { lat: 0, lon: 90 }, 10008],
    [{ lat: 35, lon: 179.5 }, { lat: 35, lon: -179.5 }, 91], // across the date line
    [{ lat: 90, lon: 0 }, { lat: 90, lon: 120 }, 0],
    [{ lat: 0, lon: 0 }, { lat: 0, lon: 180 }, 20015],
  ])('measures %o to %o', (a, b, km) => {
    expect(Math.round(distanceKm(a, b))).toBe(km);
  });

  it('leaves out stations without a position', () => {
    const station = (id: string, lat: number | null, lon: number | null): CorsStation =>
      ({ id, name: '', detail: '', note: '', lat, lon, height: null });
    const found = byDistance([station('far', 10, 0), station('none', null, null), station('near', 0, 1)], { lat: 0, lon: 0 });
    expect(found.map((n) => n.station.id)).toEqual(['near', 'far']);
  });

  it.each([
    ['35.68', 90, 35.68], [' -7 ', 90, -7], ['139.77', 90, null], ['139.77', 180, 139.77], ['-180', 180, -180],
    ['', 90, null], ['35°', 90, null], ['35,68', 90, null], ['1e1', 90, null],
  ] as const)('reads %s up to %i', (text, max, value) => {
    expect(parseDegrees(text, max)).toBe(value);
  });

  it('splits a pasted pair only', () => {
    expect(splitPair(' 35.68, 139.77 ')).toEqual(['35.68', '139.77']);
    expect(splitPair('35.68 139.77')).toEqual(['35.68', '139.77']);
    expect(splitPair('35.68')).toBeNull();
    expect(splitPair('1, 2, 3')).toBeNull();
  });

  it('shows whole kilometres', () => {
    expect([0.4, 1, 12.6].map(formatKm)).toEqual(['< 1 km', '1 km', '13 km']);
  });
});
