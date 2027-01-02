import { describe, expect, it } from 'vitest';
import { countDays, countSessions, moveStart, type DownloadRange } from './range';

const range = (start: string, end: string): DownloadRange => {
  const point = (s: string) => ({ day: s.slice(0, 10), session: s.slice(11) || 'a' });
  return { start: point(start), end: point(end) };
};

describe('download range', () => {
  it('counts both ends', () => {
    expect(countDays(range('2026-12-30', '2027-01-01'))).toBe(3);
    expect(countSessions(range('2026-12-31 w', '2027-01-01 b'))).toBe(4);
    expect(countSessions(range('2026-01-01 a', '2026-01-01 x'))).toBe(24);
  });
  it('counts nothing in reverse order', () => {
    expect(countDays(range('2026-01-02', '2026-01-01'))).toBeLessThan(1);
    expect(countSessions(range('2026-01-01 c', '2026-01-01 b'))).toBeLessThan(1);
  });
  it('moves the end with the start while both are the same', () => {
    expect(moveStart(range('2026-01-01 a', '2026-01-01 a'), { day: '2026-02-01', session: 'c' }))
      .toEqual(range('2026-02-01 c', '2026-02-01 c'));
  });
  it('keeps a full day a full day', () => {
    expect(moveStart(range('2026-01-01 a', '2026-01-01 x'), { day: '2026-02-01', session: 'a' }))
      .toEqual(range('2026-02-01 a', '2026-02-01 x'));
  });
  it('keeps the end of a longer range', () => {
    expect(moveStart(range('2026-01-01', '2026-01-05'), { day: '2026-01-03', session: 'a' }))
      .toEqual(range('2026-01-03', '2026-01-05'));
  });
});
