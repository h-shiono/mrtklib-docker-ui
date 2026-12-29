import { describe, expect, it } from 'vitest';
import { apiErrorMessage } from './apiError';

describe('apiErrorMessage (#282)', () => {
  it('a string detail as it is', () => {
    expect(apiErrorMessage({ detail: 'mrtk run is already running' }, 'x')).toBe('mrtk run is already running');
  });

  it('a validation error: the field and the reason, not what was sent', () => {
    const body = {
      detail: [{
        type: 'string_type', loc: ['body', 'streams', 'input_rover', 'type'],
        msg: 'Input should be a valid string', input: 'u:secret@host:2101/M',
      }],
    };
    expect(apiErrorMessage(body, 'x')).toBe('body.streams.input_rover.type: Input should be a valid string');
  });

  it.each([
    [null], [undefined], [{}], [{ detail: '' }], [{ detail: null }], [{ detail: {} }], [{ detail: [] }], [{ detail: [null, {}] }],
  ])('%j: the fallback', (body) => {
    expect(apiErrorMessage(body, 'HTTP 500')).toBe('HTTP 500');
  });
});
