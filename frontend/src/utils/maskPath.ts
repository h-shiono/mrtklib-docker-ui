/**
 * Masks the password portion of a stream path string.
 * Handles NTRIP format: [user[:passwd]@]addr[:port][/mntpnt]
 * The user may be empty (NTRIP Server: ":passwd@addr") or an e-mail address;
 * the password may contain '@' or '/'.
 *
 * Examples:
 *   "user:pass@rtk2go.com:2101/MOUNT" → "user:***@rtk2go.com:2101/MOUNT"
 *   ":password@caster:2101/MOUNT"     → ":***@caster:2101/MOUNT" (NTRIP Server)
 *   "user@rtk2go.com:2101/MOUNT"      → "user@rtk2go.com:2101/MOUNT" (no pass)
 *   "/dev/ttyUSB0:115200"             → "/dev/ttyUSB0:115200" (no change)
 *   ""                                → ""
 */
export function maskPath(path: string): string {
  if (!path) return path;
  // Password runs to the last '@' ('@' / '/' allowed); the user may be empty
  // (NTRIP Server ":passwd@") or an e-mail address (rtk2go). Same rules as
  // maskLogLine.
  return path.replace(
    /^([^:/\s]*):(?!\/\/)(.*)@/,
    (_, user) => `${user}:***@`
  );
}

/** What the server puts in place of a password in the relays it lists. */
export const MASKED_PASSWORD = '***';

/**
 * True if the password of a stream path is the server's mask, not a real one.
 * Split like mrtk and the backend's mask_stream_arg: the user ends at the
 * first ':' (it may be an e-mail address), the password at the last '@'.
 */
export function hasMaskedPassword(path: string): boolean {
  const userinfo = path.slice(0, Math.max(path.lastIndexOf('@'), 0));
  const colon = userinfo.indexOf(':');
  return colon >= 0 && userinfo.slice(colon + 1) === MASKED_PASSWORD;
}

/** Mask the password of one whole stream argument ("ntrip://user:pass@..." or
 *  only its path). Mirrors the backend's mask_stream_arg: local paths and
 *  Browser serial port names have no credentials. */
export function maskStreamArg(arg: string): string {
  const [prefix, scheme] = /^([\w-]+):\/\//.exec(arg) ?? ['', ''];
  if (arg.startsWith('/') || ['file', 'browser', 'browser-serial'].includes(scheme)) return arg;
  return prefix + arg.slice(prefix.length).replace(/^([^:]*):([\s\S]*)@/, (_, user) => `${user}:${MASKED_PASSWORD}@`);
}

/**
 * Mask credentials in a full log line. Mirrors the backend's
 * services/mask_credentials.py (the backend masks before broadcasting; this
 * is a second line of defence for lines composed in the browser):
 * user:pass@ (password up to the last '@', may contain '/'), secret query parameters,
 * secret-looking assignments, and Authorization Bearer/Basic values. A password
 * with a space is recognised only in "path=..." (see the backend).
 */
export function maskLogLine(line: string): string {
  return line
    .replace(/(\bpath\s*=\s*)("(?:[^"\\]|\\.)*"(?=\s*(?:[,}\]#]|$))|"[^"]*"(?=\s*(?:[,}\]#]|$))|'[^']*'(?=\s*(?:[,}\]#]|$))|\S.*)/g, (_, key, value: string) => {
      const q = /^(["']).*\1$/.exec(value)?.[1] ?? '';
      return `${key}${q}${maskStreamArg(q ? value.slice(1, -1) : value)}${q}`;
    })
    .replace(/(?:^|(?<=[\s"'=])|(?<=\/\/))([^:/\s"']*):(?!\/\/)(\S*)@/g, (_, user) => `${user}:***@`)
    .replace(
      /([?&](?:password|passwd|pass|pwd|token|access_token|api_key|apikey|key|secret)=)[^&\s]+/gi,
      (_, key) => `${key}***`,
    )
    .replace(
      /(\b\w*(?:password|passwd|token|api_key|apikey|secret)\w*\s*[=:]\s*)(\\"(?:\\\\(?:\\.|[^"\\])|\\[^"\\]|[^"\\])*(?:\\"|(?="|$))|"(?:[^"\\]|\\.)*"|"[^"]*"|'[^']*'|[^\s,&]+)/gi,
      (_, key, value: string) => {
        // \" : a quoted value inside a TOML string (see the backend)
        const q = /^(\\"|["'])[\s\S]*\1$/.exec(value)?.[1] ?? '';
        return `${key}${q}***${q}`;
      },
    )
    .replace(
      /(\bAuthorization:\s*(?:Bearer|Basic)\s+|\bBearer\s+(?=[A-Za-z0-9._~+/=-]{16,}))[A-Za-z0-9._~+/=-]+/gi,
      (_, p) => `${p}***`,
    );
}
