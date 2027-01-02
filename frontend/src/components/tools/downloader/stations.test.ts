import { describe, expect, it } from 'vitest';
import { resolveStation, searchStations } from './stations';

const station = (id: string, name = '', detail = '') => ({ id, name, detail, note: '', lat: 0, lon: 0, height: 0 });
const LIST = [station('ABLA00FRA', 'NICE'), station('LAB100FRA', 'PARIS'), station('XYZ100FRA', 'LABO'), station('XYZ200FRA')];
// As the backend returns GEONET: names in NFKC form
const GEONET = [station('0200', '山', '北県 950200'), station('0201', '山A', '北県 950201'), station('S001', 'S川', '南県 07S001')];

describe('stations', () => {
  it('finds stations by ID first, then by name', () => {
    expect(searchStations(LIST, ' lab').map((s) => s.id)).toEqual(['LAB100FRA', 'XYZ100FRA']);
    expect(searchStations(LIST, '')).toEqual(LIST);
  });

  it.each([
    ['北県', ['0200', '0201']],
    ['950201', ['0201']],
    ['山Ａ', ['0201']],
    ['０２００', ['0200']],
    ['Ｓ川', ['S001']],
  ])('finds GEONET stations by %j', (text, ids) => {
    expect(searchStations(GEONET, text).map((s) => s.id)).toEqual(ids);
  });

  it('puts a name before a prefecture', () => {
    const list = [station('0001', '川', '山県 950001'), station('0002', '北山', '川県 950002'), station('0003', '山A'), station('0004', '山')];
    expect(searchStations(list, '山').map((s) => s.id)).toEqual(['0004', '0003', '0002', '0001']);
  });

  it.each([
    ['nice', 'ABLA00FRA'],
    ['lab', 'LAB100FRA'],
    ['new100fra', 'NEW100FRA'], // complete, but not in the list
    ['xyz', null], // two stations
    ['', null],
    ['../../etc', null],
  ])('resolves %j to %j', (text, id) => {
    expect(resolveStation(LIST, text, 9)).toBe(id);
  });

  it.each([
    ['950200', '0200'],
    ['07s001', 'S001'],
    ['山', '0200'],
    ['2105', '2105'], // complete, but not in the list
    ['北県', null],
    ['../a', null],
  ])('resolves the GEONET station %j to %j', (text, id) => {
    expect(resolveStation(GEONET, text, 4)).toBe(id);
  });
});
