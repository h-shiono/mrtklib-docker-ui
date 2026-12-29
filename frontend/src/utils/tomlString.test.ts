import { describe, expect, it } from 'vitest';
import { tomlString } from './tomlString';

// Same rules as the backend's toml_string (#263).
describe('tomlString', () => {
  it.each([
    ['plain é 日本', '"plain é 日本"'],
    ['pa"ss', '"pa\\"ss"'],
    ['pa\\tss', '"pa\\\\tss"'],
    ['a\tb\nc', '"a\\tb\\nc"'],
    ['\x01\x1f\x7f', '"\\u0001\\u001F\\u007F"'],
    // A typed "\u001f" is text, not an escape.
    ['\\u001f', '"\\\\u001f"'],
  ])('%j', (value, expected) => {
    expect(tomlString(value)).toBe(expected);
  });
});
