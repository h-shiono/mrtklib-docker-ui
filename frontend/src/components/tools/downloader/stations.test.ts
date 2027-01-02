import { describe, expect, it } from 'vitest';
import { resolveStation, searchStations } from './stations';

const station = (id: string, name = '') => ({ id, name, lat: 0, lon: 0, height: 0 });
const LIST = [station('ABLA00FRA', 'NICE'), station('LAB100FRA', 'PARIS'), station('XYZ100FRA', 'LABO'), station('XYZ200FRA')];

describe('stations', () => {
  it('finds stations by ID first, then by name', () => {
    expect(searchStations(LIST, ' lab').map((s) => s.id)).toEqual(['LAB100FRA', 'XYZ100FRA']);
    expect(searchStations(LIST, '')).toEqual(LIST);
  });

  it.each([
    ['nice', 'ABLA00FRA'],
    ['lab', 'LAB100FRA'],
    ['new100fra', 'NEW100FRA'], // complete, but not in the list
    ['xyz', null], // two stations
    ['', null],
    ['../../etc', null],
  ])('resolves %j to %j', (text, id) => {
    expect(resolveStation(LIST, text)).toBe(id);
  });
});
