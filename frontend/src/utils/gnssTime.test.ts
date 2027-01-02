import { describe, expect, it } from 'vitest';
import { dayToYearDoy, gpsWeekOfDay, yearDoyToDay } from './gnssTime';

describe('day helpers', () => {
  it('converts between a date and the day of year', () => {
    expect(dayToYearDoy('2026-12-16')).toEqual({ year: 2026, doy: 350 });
    expect(yearDoyToDay(2026, 350)).toBe('2026-12-16');
    expect(dayToYearDoy('2024-12-31')).toEqual({ year: 2024, doy: 366 });
  });
  it('keeps day 366 inside a common year', () => {
    expect(yearDoyToDay(2024, 366)).toBe('2024-12-31');
    expect(yearDoyToDay(2026, 366)).toBe('2026-12-31');
  });
  it('starts a GPS week on Sunday', () => {
    expect(gpsWeekOfDay('2026-01-03')).toBe(2399);
    expect(gpsWeekOfDay('2026-01-04')).toBe(2400);
  });
});
