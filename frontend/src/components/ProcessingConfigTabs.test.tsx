import { fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProcessingConfigPanel, TomlDrawer } from './ProcessingConfigTabs';
import { DEFAULT_MRTK_POST_CONFIG } from '../types/mrtkPostConfig';
import { renderWithMantine } from '../test/render';

const execution = {
  roverFile: '/workspace/rover.obs', onRoverFileChange: vi.fn(),
  baseFile: '', onBaseFileChange: vi.fn(),
  navFile: '/workspace/nav.nav', onNavFileChange: vi.fn(),
  correctionFiles: [], onCorrectionFilesChange: vi.fn(),
  outputFile: '/workspace/out.pos', onOutputFileChange: vi.fn(),
  needsBase: false, onQcPreview: vi.fn(), roverFileValid: true,
};

function renderPanel(readOnly: boolean) {
  const onConfigChange = vi.fn();
  renderWithMantine(
    <ProcessingConfigPanel
      config={DEFAULT_MRTK_POST_CONFIG}
      onConfigChange={onConfigChange}
      execution={execution}
      readOnly={readOnly}
    />,
  );
  return onConfigChange;
}

describe('ProcessingConfigPanel read-only (#203)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('[]', { status: 200 })));
    execution.onRoverFileChange.mockClear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('takes no edits, says why, and keeps the rail usable', async () => {
    const user = userEvent.setup();
    const onConfigChange = renderPanel(true);
    expect(screen.getByText('Locked while running. Stop to edit.')).toBeInTheDocument();

    const rover = screen.getByDisplayValue('/workspace/rover.obs');
    expect(rover).toBeDisabled();
    await user.type(rover, 'x');
    expect(execution.onRoverFileChange).not.toHaveBeenCalled();

    // The rail and its filter are outside the lock.
    await user.type(screen.getByRole('textbox', { name: 'Filter sections' }), 'mo');
    await user.click(screen.getByRole('button', { name: 'Mode' }));
    const mode = screen.getByRole('textbox', { name: 'Positioning Mode' });
    expect(mode).toBeDisabled();
    await user.click(mode);
    expect(screen.queryByRole('option')).toBeNull();
    expect(onConfigChange).not.toHaveBeenCalled();
  });

  it('drops a write from a modal opened before the lock', async () => {
    // The SNR mask and signal modals render outside the fieldset, and a run
    // can start (from another tab) while one is open.
    const onConfigChange = vi.fn();
    function Harness() {
      const [readOnly, setReadOnly] = useState(false);
      return (
        <>
          <button type="button" hidden onClick={() => setReadOnly(true)}>lock</button>
          <ProcessingConfigPanel config={DEFAULT_MRTK_POST_CONFIG} onConfigChange={onConfigChange} execution={execution} readOnly={readOnly} />
        </>
      );
    }
    renderWithMantine(<Harness />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Mode' }));
    await user.click(screen.getByRole('button', { name: 'Edit SNR Mask...' }));
    // A direct click: the run starts elsewhere, the modal stays open.
    fireEvent.click(screen.getByText('lock'));
    await user.click(await screen.findByRole('button', { name: 'Save' }));
    expect(onConfigChange).not.toHaveBeenCalled();
  });

  it('drops a file picked in a browser opened before the lock', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/api/files/browse')) {
        return new Response(JSON.stringify({
          path: '/data', items: [{ name: 'new.obs', path: '/data/new.obs', type: 'file', size: 1 }],
        }), { status: 200 });
      }
      if (url.endsWith('/api/files/roots')) {
        return new Response(JSON.stringify([{ path: '/data', label: 'Data', writable: false, mounted: true }]), { status: 200 });
      }
      return new Response('[]', { status: 200 });
    }));
    function Harness() {
      const [readOnly, setReadOnly] = useState(false);
      return (
        <>
          <button type="button" hidden onClick={() => setReadOnly(true)}>lock</button>
          <ProcessingConfigPanel config={DEFAULT_MRTK_POST_CONFIG} onConfigChange={vi.fn()} execution={execution} readOnly={readOnly} />
        </>
      );
    }
    renderWithMantine(<Harness />);
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: 'Browse' })[0]);
    await user.click(await screen.findByText('new.obs'));
    fireEvent.click(screen.getByText('lock'));  // a run starts elsewhere
    await user.click(screen.getByRole('button', { name: 'Select' }));
    expect(execution.onRoverFileChange).not.toHaveBeenCalled();
  });

  it('is editable when not running', async () => {
    const user = userEvent.setup();
    renderPanel(false);
    expect(screen.queryByText('Locked while running. Stop to edit.')).toBeNull();
    await user.type(screen.getByDisplayValue('/workspace/rover.obs'), 'x');
    expect(execution.onRoverFileChange).toHaveBeenCalled();
  });
});

describe('TOML Preview', () => {
  it('escapes strings like the backend (#263)', async () => {
    const d = DEFAULT_MRTK_POST_CONFIG;
    renderWithMantine(
      <TomlDrawer
        opened
        onClose={vi.fn()}
        config={{ ...d, server: { ...d.server, startCmd: 'say "hi" \\t' } }}
        streams={{ 'log.stream1': { type: 'file', path: '/workspace/a"b.log', format: '' } }}
      />,
    );
    expect(await screen.findByText('"say \\"hi\\" \\\\t"')).toBeInTheDocument();
    expect(screen.getByText('"/workspace/a\\"b.log"')).toBeInTheDocument();
  });
});

describe('Correction source and satellite ephemeris (#267)', () => {
  function Panel() {
    const [config, setConfig] = useState(DEFAULT_MRTK_POST_CONFIG);
    return <ProcessingConfigPanel config={config} onConfigChange={setConfig} defaultSection="mode" />;
  }
  const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });
  async function pick(user: ReturnType<typeof userEvent.setup>, name: string, option: string) {
    await user.click(field(name));
    await user.click(await screen.findByRole('option', { name: option }));
  }

  it('offers only what MRTKLIB accepts, and follows the mode', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Panel />);
    expect(field('Satellite Ephemeris').value).toBe('Broadcast');

    await pick(user, 'Positioning Mode', 'PPP-Kinematic');
    expect(field('Satellite Ephemeris').value).toBe('Precise');
    expect(field('Satellite Ephemeris')).toBeDisabled();

    await pick(user, 'Correction', 'MADOCA-PPP (QZSS L6E)');
    expect(field('Satellite Ephemeris').value).toBe('Broadcast+SSR APC');
    await user.click(field('Satellite Ephemeris'));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Broadcast+SSR APC', 'Broadcast+SSR CoM']);
    await user.keyboard('{Escape}');

    await pick(user, 'Positioning Mode', 'Kinematic');
    expect(field('Satellite Ephemeris').value).toBe('Broadcast');
  });

  it('starts PPP with settings mrtk accepts, and warns about others (#274)', async () => {
    const user = userEvent.setup();
    renderWithMantine(<Panel />);
    await pick(user, 'Positioning Mode', 'PPP-Kinematic');
    expect(field('Ionosphere').value).toBe('Iono-Free LC');
    expect(screen.queryByRole('status')).toBeNull();

    await pick(user, 'Correction', 'SouthPAN PVS (L5 MT32)');
    expect(screen.getByRole('status')).toHaveTextContent('SouthPAN PVS needs GPS signals L1/L5 (Method).');
    await pick(user, 'Correction', 'IGS (precise files)');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows the warning beside AR Mode too', () => {
    const config = structuredClone(DEFAULT_MRTK_POST_CONFIG);
    Object.assign(config.positioning, { positioningMode: 'ppp-static', correction: 'igs', ephemerisOption: 'precise' });
    renderWithMantine(<ProcessingConfigPanel config={config} onConfigChange={() => {}} defaultSection="ar" />);
    expect(screen.getByRole('status')).toHaveTextContent('Estimate STEC');
    expect(field('AR Mode')).toBeEnabled();
  });
});

describe('Fields added for #231 and #248', () => {
  function setup(mode: 'kinematic' | 'ppp-static' | 'ppp-rtk', section: string, ionosphere: 'est-stec' | 'dual-freq' = 'est-stec') {
    const config = structuredClone(DEFAULT_MRTK_POST_CONFIG);
    config.positioning.positioningMode = mode;
    config.positioning.atmosphere.ionosphere = ionosphere;
    const onConfigChange = vi.fn();
    renderWithMantine(<ProcessingConfigPanel config={config} onConfigChange={onConfigChange} defaultSection={section} />);
    return { user: userEvent.setup(), onConfigChange };
  }
  const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });

  it('sets the Doppler slip threshold', async () => {
    const { user, onConfigChange } = setup('kinematic', 'ar');
    await user.clear(field('Slip Threshold — Doppler (cyc/s)'));
    await user.type(field('Slip Threshold — Doppler (cyc/s)'), '5');
    expect(onConfigChange.mock.lastCall![0].slipDetection.doppler).toBe(5);
  });

  it('code innovation is empty until set, and for relative modes only', async () => {
    const { user, onConfigChange } = setup('kinematic', 'kf');
    const code = field('Code Innovation Threshold (m)');
    expect(code.value).toBe('');
    await user.type(code, '0');
    expect(onConfigChange.mock.lastCall![0].rejection.codeInnovation).toBe(0);
    expect(field('Semi-codeless Code Factor')).toBeDisabled();
  });

  it.each([
    ['ppp-static', 'est-stec', true],
    ['ppp-static', 'dual-freq', false],
    ['ppp-rtk', 'est-stec', false],
  ] as const)('the semi-codeless factor in %s with %s: enabled %s', (mode, iono, enabled) => {
    setup(mode, 'kf', iono);
    expect(field('Semi-codeless Code Factor').disabled).toBe(!enabled);
    expect(field('Code Innovation Threshold (m)')).toBeDisabled();
  });
});
