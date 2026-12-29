import { describe, expect, it } from 'vitest';
import {
  composeNtripPath,
  isNtripType,
  ntripFieldVisibility,
  parseNtripPath,
  type NtripFields,
} from './ntripPath';

describe('parseNtripPath', () => {
  it.each<[string, NtripFields]>([
    // ntrip (client): full form
    [
      'user:pass@rtk2go.com:2101/MOUNT',
      { user: 'user', password: 'pass', host: 'rtk2go.com', port: '2101', mount: 'MOUNT' },
    ],
    // ntrips (server): empty user
    [
      ':secret@caster:2101/MOUNT',
      { user: '', password: 'secret', host: 'caster', port: '2101', mount: 'MOUNT' },
    ],
    // ntripc (caster): no host
    [
      'user:pass@:2101/MOUNT',
      { user: 'user', password: 'pass', host: '', port: '2101', mount: 'MOUNT' },
    ],
    // host only
    [
      'rtk2go.com:2101/MOUNT',
      { user: '', password: '', host: 'rtk2go.com', port: '2101', mount: 'MOUNT' },
    ],
    // password containing '@' (split at the LAST '@')
    [
      'user:p@ss@caster:2101/M',
      { user: 'user', password: 'p@ss', host: 'caster', port: '2101', mount: 'M' },
    ],
    // password containing '/' (kept whole; mount is after host's '/')
    [
      'user:pa/ss@caster:2101/MOUNT',
      { user: 'user', password: 'pa/ss', host: 'caster', port: '2101', mount: 'MOUNT' },
    ],
    // e-mail user name (rtk2go); user is before the FIRST ':'
    [
      'me@example.com:pass@rtk2go.com:2101/M',
      { user: 'me@example.com', password: 'pass', host: 'rtk2go.com', port: '2101', mount: 'M' },
    ],
    // no port
    [
      'user:pass@caster/MOUNT',
      { user: 'user', password: 'pass', host: 'caster', port: '', mount: 'MOUNT' },
    ],
    // percent-encoded password: decodetcppath URL-decodes it, so the field
    // shows the decoded text (the literal '%' was sent as '%25')
    [
      'user:p%2541ss@caster:2101/M',
      { user: 'user', password: 'p%41ss', host: 'caster', port: '2101', mount: 'M' },
    ],
    // empty
    ['', { user: '', password: '', host: '', port: '', mount: '' }],
  ])('%s', (path, expected) => {
    expect(parseNtripPath(path)).toEqual(expected);
  });
});

describe('percent-encoding of credentials (mrtk decodetcppath)', () => {
  it('encodes a literal % in the password as %25 so mrtk keeps it', () => {
    const path = composeNtripPath({
      user: '', password: 'p%41ss', host: 'caster', port: '2101', mount: 'M',
    });
    expect(path).toBe(':p%2541ss@caster:2101/M');
  });

  it('round-trips a password that contains a percent sign', () => {
    const fields: NtripFields = {
      user: 'u', password: '50%off', host: 'h', port: '2101', mount: 'M',
    };
    expect(parseNtripPath(composeNtripPath(fields))).toEqual(fields);
  });

  it('decodes a multibyte (UTF-8) escape as one character', () => {
    // '%C3%A9' is 'é'; decode the bytes as UTF-8, not one char per byte
    expect(parseNtripPath(':%C3%A9@h:2101/M').password).toBe('é');
  });

  it('round-trips a non-ASCII password', () => {
    const fields: NtripFields = {
      user: '', password: 'é', host: 'h', port: '2101', mount: 'M',
    };
    expect(parseNtripPath(composeNtripPath(fields))).toEqual(fields);
  });

  it('encodes a colon in the user so the split stays unambiguous', () => {
    const path = composeNtripPath({
      user: 'a:b', password: 'pw', host: 'h', port: '2101', mount: 'M',
    });
    expect(path).toBe('a%3Ab:pw@h:2101/M');
    expect(parseNtripPath(path)).toEqual({
      user: 'a:b', password: 'pw', host: 'h', port: '2101', mount: 'M',
    });
  });
});

describe('round-trip: parse -> compose is identity for valid paths', () => {
  it.each([
    'user:pass@rtk2go.com:2101/MOUNT',
    ':secret@caster:2101/MOUNT',
    'user:pass@:2101/MOUNT',
    'rtk2go.com:2101/MOUNT',
    'user:p@ss@caster:2101/M',
    'user:pa/ss@caster:2101/MOUNT',
    'me@example.com:pass@rtk2go.com:2101/M',
    'user:pass@caster/MOUNT',
    ':2101/MOUNT',
    '',
  ])('%s', (path) => {
    expect(composeNtripPath(parseNtripPath(path))).toBe(path);
  });
});

describe('round-trip: compose -> parse is identity for field sets', () => {
  it.each<NtripFields>([
    { user: 'u', password: 'p', host: 'h', port: '2101', mount: 'M' },
    { user: '', password: 'p', host: 'h', port: '2101', mount: 'M' },
    { user: 'u', password: 'p', host: '', port: '2101', mount: 'M' },
    { user: '', password: '', host: 'h', port: '', mount: '' },
    { user: 'u', password: '', host: 'h', port: '', mount: '' },
    { user: '', password: '', host: '', port: '', mount: '' },
  ])('%o', (fields) => {
    expect(parseNtripPath(composeNtripPath(fields))).toEqual(fields);
  });
});

describe('isNtripType / ntripFieldVisibility', () => {
  it('classifies NTRIP types', () => {
    expect(isNtripType('ntripcli')).toBe(true);
    expect(isNtripType('ntripsvr')).toBe(true);
    expect(isNtripType('ntripcas')).toBe(true);
    expect(isNtripType('tcpsvr')).toBe(false);
    expect(isNtripType('file')).toBe(false);
  });

  it('hides user for NTRIP Server and host for NTRIP Caster', () => {
    expect(ntripFieldVisibility('ntripcli')).toEqual({ user: true, host: true });
    expect(ntripFieldVisibility('ntripsvr')).toEqual({ user: false, host: true });
    expect(ntripFieldVisibility('ntripcas')).toEqual({ user: true, host: false });
  });
});
