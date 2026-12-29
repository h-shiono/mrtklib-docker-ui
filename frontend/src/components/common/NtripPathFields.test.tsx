import { useState } from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { NtripPathFields } from './NtripPathFields';
import { renderWithMantine } from '../../test/render';
import type { StreamType } from '../../types/streamConfig';

/** The parent owns the canonical path string, as the relay builder does. */
function Harness({
  type = 'ntripcli',
  initial = '',
  onPath,
}: {
  type?: StreamType;
  initial?: string;
  onPath?: (v: string) => void;
}) {
  const [path, setPath] = useState(initial);
  return (
    <>
      <NtripPathFields
        type={type}
        value={path}
        onChange={(v) => {
          setPath(v);
          onPath?.(v);
        }}
      />
      <output data-testid="path">{path}</output>
    </>
  );
}

const host = () => screen.getByRole('textbox', { name: 'Host' }) as HTMLInputElement;
const port = () => screen.getByRole('textbox', { name: 'Port' }) as HTMLInputElement;
const mount = () => screen.getByRole('textbox', { name: 'Mountpoint' }) as HTMLInputElement;
const path = () => screen.getByTestId('path').textContent;

describe('NtripPathFields', () => {
  it('typing fields composes the canonical path', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Harness />);
    await user.type(host(), 'caster.example');
    await user.type(port(), '2101');
    await user.type(mount(), 'MOUNT');
    expect(path()).toBe('caster.example:2101/MOUNT');
  });

  it('keeps typed field text when the parent echoes the emitted path', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Harness />);
    // A '/' in the host would re-split into a mountpoint if the fields reflowed
    // through parse; the echoed value equals what we emitted, so they must not.
    await user.type(host(), 'a/');
    expect(host().value).toBe('a/');
    expect(path()).toBe('a/');
  });

  it('a new external value replaces the displayed fields', async () => {
    // A preset load / raw-command edit / type switch pushes a new `value` in
    // from outside; the fields must re-seed from it rather than keep stale text.
    function ExternalHarness() {
      const [p, setP] = useState('one.example:2101/M1');
      return (
        <>
          <NtripPathFields type="ntripcli" value={p} onChange={setP} />
          <button type="button" onClick={() => setP('two.example:2102/M2')}>
            load
          </button>
        </>
      );
    }
    const user = userEvent.setup();
    renderWithMantine(<ExternalHarness />);
    expect(host().value).toBe('one.example');
    expect(mount().value).toBe('M1');
    await user.click(screen.getByRole('button', { name: 'load' }));
    expect(host().value).toBe('two.example');
    expect(port().value).toBe('2102');
    expect(mount().value).toBe('M2');
  });

  it('hides the user field for NTRIP Server and the host for NTRIP Caster', () => {
    const { unmount } = renderWithMantine(<Harness type="ntripsvr" />);
    expect(screen.queryByRole('textbox', { name: 'User' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Host' })).not.toBeNull();
    unmount();
    renderWithMantine(<Harness type="ntripcas" />);
    expect(screen.queryByRole('textbox', { name: 'Host' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'User' })).not.toBeNull();
  });

  it('composes NTRIP Server as an empty-user `:passwd@` path', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Harness type="ntripsvr" />);
    await user.type(host(), 'caster.example');
    await user.type(port(), '2101');
    await user.type(mount(), 'MOUNT');
    // NTRIP Server has no user, so the password composes as ":pass@…".
    const pass = screen.getByLabelText('Password') as HTMLInputElement;
    await user.type(pass, 'secret');
    expect(path()).toBe(':secret@caster.example:2101/MOUNT');
  });

  it('restored `***` password: empty field, keeps `***` until re-typed', async () => {
    const user = userEvent.setup();
    // A reloaded running relay comes back with its password masked.
    renderWithMantine(<Harness type="ntripsvr" initial=":***@caster.example:2101/MOUNT" />);
    const pass = screen.getByLabelText('Password') as HTMLInputElement;
    expect(pass.value).toBe(''); // not shown as dots that look saved
    expect(pass.placeholder).toBe('Re-enter the password');
    // Editing another field must keep `***` so the Start guard still fires.
    await user.clear(mount());
    await user.type(mount(), 'OTHER');
    expect(path()).toBe(':***@caster.example:2101/OTHER');
    // Re-typing replaces the mask — no `***secret` that slips past the guard.
    await user.type(pass, 'secret');
    expect(path()).toBe(':secret@caster.example:2101/OTHER');
  });

  it('pasting a full path into Host splits it across the fields', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Harness type="ntripcli" />);
    await user.click(host());
    await user.paste('user:secret@caster.example:2101/MOUNT');
    // The password is not left sitting in the Host box as plain text.
    expect(host().value).toBe('caster.example');
    expect(port().value).toBe('2101');
    expect(mount().value).toBe('MOUNT');
    expect(path()).toBe('user:secret@caster.example:2101/MOUNT');
  });

  it('pasting host:port keeps the other fields (no wipe)', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Harness type="ntripcli" initial="user:secret@old:2101/MOUNT" />);
    await user.click(host());
    await user.paste('new.example:2102');
    expect(path()).toBe('user:secret@new.example:2102/MOUNT');
  });

  it.each([
    ['newuser:@new.example:2101/N', 'newuser@new.example:2101/N'],
    ['newuser@new.example:2101/N', 'newuser@new.example:2101/N'],
    [':newpass@new.example:2101/N', ':newpass@new.example:2101/N'],
    ['@new.example:2101/N', 'new.example:2101/N'],
  ])('pasting %s does not send the old credentials to the new caster', async (text, expected) => {
    const user = userEvent.setup();
    renderWithMantine(<Harness type="ntripcli" initial="olduser:secret@old.example:2101/M" />);
    await user.click(host());
    await user.paste(text);
    expect(path()).toBe(expected);
  });

  it('trims a trailing newline so it does not land in the mountpoint', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Harness type="ntripcli" />);
    await user.click(host());
    await user.paste('user:secret@h:2101/M\n');
    expect(path()).toBe('user:secret@h:2101/M');
  });

  it('strips an ntrip:// scheme before splitting', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Harness type="ntripcli" />);
    await user.click(host());
    await user.paste('ntrip://user:secret@h:2101/M');
    expect(path()).toBe('user:secret@h:2101/M');
  });

  it('strips a scheme from a host-only path', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Harness type="ntripcli" />);
    await user.click(host());
    await user.paste('ntrips://h:2101/M');
    expect(host().value).toBe('h');
    expect(path()).toBe('h:2101/M');
  });

  it('strips a scheme from a scheme+host paste without touching other fields', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Harness type="ntripcli" initial="old:2101/MOUNT" />);
    await user.click(host());
    await user.paste('ntrip://caster.example');
    expect(host().value).toBe('caster.example'); // not 'ntrip://caster.example'
    expect(port().value).toBe('2101');
    expect(mount().value).toBe('MOUNT');
  });

  it('inserts a bare host fragment at the cursor instead of replacing', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Harness type="ntripcli" initial="caster.:2101/M" />);
    const h = host();
    await user.click(h); // caret at the end of "caster."
    // A copied fragment often carries a trailing newline; trimming alone must
    // not hijack the paste and replace the whole field.
    await user.paste('example.com\n');
    expect(h.value).toContain('caster.example.com'); // inserted, not replaced
    expect(port().value).toBe('2101');
  });
});
