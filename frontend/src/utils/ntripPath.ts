import type { StreamType } from '../types/streamConfig';

/**
 * Structured fields of an NTRIP stream path (the portion after `type://`).
 *
 * The three NTRIP stream types share one grammar family:
 *   ntrip  (ntripcli):  [user[:passwd]@]addr[:port][/mntpnt]
 *   ntrips (ntripsvr):  [:passwd@]addr[:port]/mntpnt
 *   ntripc (ntripcas):  [user:passwd@][:port]/mntpnt
 *
 * which all reduce to `[userinfo@]host[:port][/mount]`, where `userinfo`
 * is `user[:password]` (user may be empty, e.g. NTRIP Server's `:passwd@`).
 */
export interface NtripFields {
  user: string;
  password: string;
  host: string;
  port: string;
  mount: string;
}

export const EMPTY_NTRIP_FIELDS: NtripFields = {
  user: '',
  password: '',
  host: '',
  port: '',
  mount: '',
};

const NTRIP_TYPES: ReadonlySet<StreamType> = new Set<StreamType>([
  'ntripcli',
  'ntripsvr',
  'ntripcas',
]);

export function isNtripType(type: StreamType): boolean {
  return NTRIP_TYPES.has(type);
}

/** Which fields each NTRIP type offers. The grammar fixes the rest:
 *  NTRIP Server has no user (`:passwd@`); NTRIP Caster is local, so no host. */
export function ntripFieldVisibility(type: StreamType): {
  user: boolean;
  host: boolean;
} {
  switch (type) {
    case 'ntripsvr':
      return { user: false, host: true };
    case 'ntripcas':
      return { user: true, host: false };
    default: // ntripcli
      return { user: true, host: true };
  }
}

/**
 * Split an NTRIP path string into fields. Mirrors the credential-masking
 * grammar (services/mask_credentials.py): the user/password token runs to the
 * LAST '@', so a password containing '@' or '/' is kept whole; within it the
 * user is everything before the FIRST ':'. Best effort — an unparseable path
 * round-trips through `host` unchanged.
 */
export function parseNtripPath(path: string): NtripFields {
  if (!path) return { ...EMPTY_NTRIP_FIELDS };

  let user = '';
  let password = '';
  let rest = path;

  const at = path.lastIndexOf('@');
  if (at >= 0) {
    const userinfo = path.slice(0, at);
    rest = path.slice(at + 1);
    const colon = userinfo.indexOf(':');
    if (colon >= 0) {
      user = userinfo.slice(0, colon);
      password = userinfo.slice(colon + 1);
    } else {
      user = userinfo;
    }
  }

  // rest = addr[:port][/mount]
  let hostport = rest;
  let mount = '';
  const slash = rest.indexOf('/');
  if (slash >= 0) {
    hostport = rest.slice(0, slash);
    mount = rest.slice(slash + 1);
  }

  let host = hostport;
  let port = '';
  const colon = hostport.lastIndexOf(':');
  if (colon >= 0) {
    host = hostport.slice(0, colon);
    port = hostport.slice(colon + 1);
  }

  return { user, password, host, port, mount };
}

/**
 * Compose fields back into an NTRIP path string. Inverse of parseNtripPath
 * for any fields it produces, so the string model round-trips.
 */
export function composeNtripPath(fields: NtripFields): string {
  const { user, password, host, port, mount } = fields;

  let userinfo = '';
  if (user || password) {
    userinfo = (password ? `${user}:${password}` : user) + '@';
  }

  let hostport = host;
  if (port) hostport += `:${port}`;

  let path = userinfo + hostport;
  if (mount) path += `/${mount}`;
  return path;
}
