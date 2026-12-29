/** FastAPI's validation error, one entry of `detail` in a 422 response. */
interface ValidationError {
  msg?: string;
  loc?: (string | number)[];
}

/**
 * The text of an API error response. `detail` is a string, or a list of
 * objects when FastAPI refuses the request body. Only `loc` and `msg` of those
 * are used: `input` repeats what was sent, which may hold a password.
 */
export function apiErrorMessage(body: unknown, fallback: string): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string') return detail || fallback;
  if (!Array.isArray(detail)) return fallback;
  const parts = (detail as (ValidationError | null)[]).flatMap((e) =>
    e?.msg ? [e.loc?.length ? `${e.loc.join('.')}: ${e.msg}` : e.msg] : []);
  return parts.join('; ') || fallback;
}
