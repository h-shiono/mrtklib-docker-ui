/**
 * A string as a quoted TOML basic string, escaped like the backend's
 * toml_string (services/private_toml.py), so the preview shows what is written.
 */
export function tomlString(value: string): string {
  // JSON uses the same escapes, but writes lower-case hex digits, which mrtk
  // refuses, and leaves DEL as it is.
  return JSON.stringify(value)
    .replace(/\x7f/g, '\\u007f')
    .replace(/(\\\\)|\\u([0-9a-f]{4})/g, (m, backslash, hex: string) => (backslash ? m : `\\u${hex.toUpperCase()}`));
}
