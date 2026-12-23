import { describe, expect, it } from 'vitest';
import { hasMaskedPassword, maskLogLine, maskPath, maskStreamArg } from './maskPath';
import { readFixture } from '../test/fixtures';

interface MaskCase {
  group: string;
  line: string;
  expected: string;
}

// Shared with tests/test_mask_credentials.py (backend mask_log_line).
const { cases, stream_args: streamArgs } = readFixture<{
  cases: MaskCase[];
  stream_args: { arg: string; expected: string }[];
}>('mask_cases.json');

describe('maskLogLine (shared cases with the backend)', () => {
  it('has cases', () => {
    expect(cases.length).toBeGreaterThan(0);
  });
  it.each(cases)('$group: $line', ({ line, expected }) => {
    expect(maskLogLine(line)).toBe(expected);
  });
});

describe('maskStreamArg (shared cases with the backend)', () => {
  it.each(streamArgs)('$arg', ({ arg, expected }) => {
    expect(maskStreamArg(arg)).toBe(expected);
  });
});

describe('maskPath', () => {
  it.each([
    ['user:pass@rtk2go.com:2101/MOUNT', 'user:***@rtk2go.com:2101/MOUNT'],
    // NTRIP Server path: empty user, ":passwd@addr".
    [':password@caster:2101/MOUNT', ':***@caster:2101/MOUNT'],
    [':p@ss/w@caster:2101/M', ':***@caster:2101/M'],
    // NTRIP Caster output (":PORT/MOUNT") has no password to mask.
    [':2101/MOUNT', ':2101/MOUNT'],
    ['user:p@ss@caster:2101/M', 'user:***@caster:2101/M'],
    ['user:pa/ss@caster:2101/MOUNT', 'user:***@caster:2101/MOUNT'],
    ['me@example.com:pass@rtk2go.com:2101/M', 'me@example.com:***@rtk2go.com:2101/M'],
    ['user@rtk2go.com:2101/MOUNT', 'user@rtk2go.com:2101/MOUNT'],
    ['/dev/ttyUSB0:115200', '/dev/ttyUSB0:115200'],
    ['ttyACM0:115200:8:n:1', 'ttyACM0:115200:8:n:1'],
    ['192.168.1.10:2101', '192.168.1.10:2101'],
    ['', ''],
  ])('%s', (path, expected) => {
    expect(maskPath(path)).toBe(expected);
  });
});

describe('hasMaskedPassword', () => {
  const pathOf = (arg: string) => arg.replace(/^\w+:\/\//, '');

  // The relays the backend lists: Start must refuse every one it masked, and
  // must not refuse a path as the user typed it.
  it.each(streamArgs)('$expected', ({ arg, expected }) => {
    expect(hasMaskedPassword(pathOf(expected))).toBe(arg !== expected);
    expect(hasMaskedPassword(pathOf(arg))).toBe(false);
  });

  it.each(['u:***x@h:2101/M', 'u:x***@h:2101/M', 'u:***@x@h:2101/M', '***@h:2101/M', ''])(
    'is false for %j', (path) => {
      expect(hasMaskedPassword(path)).toBe(false);
    },
  );
});
