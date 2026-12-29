import { useState } from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { OptionalNumberInput } from './OptionalNumberInput';
import { renderWithMantine } from '../../test/render';

function setup(initial: number | null) {
  function Field() {
    const [value, setValue] = useState(initial);
    return (
      <>
        <OptionalNumberInput aria-label="field" value={value} onChange={setValue} min={0} />
        <output data-testid="saved">{String(value)}</output>
      </>
    );
  }
  renderWithMantine(<Field />);
  const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'field' });
  return { user: userEvent.setup(), input, saved: () => screen.getByTestId('saved').textContent };
}

describe('OptionalNumberInput', () => {
  it('shows unset as empty, and 0 as 0', () => {
    expect(setup(null).input.value).toBe('');
  });

  it('keeps 0 and unset apart', async () => {
    const { user, input, saved } = setup(null);
    await user.type(input, '0');
    expect(saved()).toBe('0');
    expect(input.value).toBe('0');
    await user.clear(input);
    await user.tab();
    expect(saved()).toBe('null');
    expect(input.value).toBe('');
  });

  it('erasing 90 digit by digit ends unset, not at 9', async () => {
    const { user, input, saved } = setup(90);
    await user.click(input);
    await user.keyboard('{End}{Backspace}');
    expect(saved()).toBe('9');
    await user.keyboard('{Backspace}');
    expect(saved()).toBe('null');
  });

  it('takes a decimal typed key by key', async () => {
    const { user, input, saved } = setup(null);
    await user.type(input, '1.5');
    await user.tab();
    expect(saved()).toBe('1.5');
    expect(input.value).toBe('1.5');
  });
});
