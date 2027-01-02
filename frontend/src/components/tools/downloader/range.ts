import { utcDay } from '../../../utils/gnssTime';

/** The hourly files of a QZSS L6 archive day: a is 00 h, x is 23 h. */
export const SESSIONS = [...'abcdefghijklmnopqrstuvwx'];

/** Start or end of a range. Only the QZSS archives have sessions. */
export interface RangePoint {
  /** YYYY-MM-DD */
  day: string;
  session: string;
}

/** Both ends are included. */
export interface DownloadRange {
  start: RangePoint;
  end: RangePoint;
}

/** One day, or its first session. */
export function singleDay(daysAgo: number): DownloadRange {
  const point = { day: utcDay(daysAgo), session: SESSIONS[0] };
  return { start: point, end: point };
}

/** Number of days; 0 or less if the end is before the start. */
export function countDays({ start, end }: DownloadRange): number {
  return Math.round((Date.parse(end.day) - Date.parse(start.day)) / 86_400_000) + 1;
}

/** Number of sessions; 0 or less if the end is before the start. */
export function countSessions(range: DownloadRange): number {
  const { start, end } = range;
  return (countDays(range) - 1) * SESSIONS.length
    + SESSIONS.indexOf(end.session) - SESSIONS.indexOf(start.session) + 1;
}

/** Move the start. The end goes with it as long as both are the same, so that
 *  one day stays one day; a longer range keeps its end. */
export function moveStart({ start, end }: DownloadRange, next: RangePoint): DownloadRange {
  if (end.day !== start.day) return { start: next, end };
  return {
    start: next,
    end: { day: next.day, session: end.session === start.session ? next.session : end.session },
  };
}
