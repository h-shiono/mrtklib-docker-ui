/**
 * What the correction source asks of the rest of the configuration (#274).
 * The pairs of mode, correction and ephemeris are in types/mrtkPostConfig.
 */

import {
  DEFAULT_AMBIGUITY_RESOLUTION,
  DEFAULT_ATMOSPHERE,
  withCorrectionSource,
  type AmbiguityResolutionConfig,
  type CorrectionProvider,
  type IonosphereCorrection,
  type MrtkPostConfig,
  type PositioningMode,
} from '../types/mrtkPostConfig';

type Pair = { ionosphere: IonosphereCorrection; ar: AmbiguityResolutionConfig['mode'] };

const FORM_DEFAULT: Pair = { ionosphere: DEFAULT_ATMOSPHERE.ionosphere, ar: DEFAULT_AMBIGUITY_RESOLUTION.mode };

// Float PPP on the iono-free combination: runs with every PPP source and
// needs no phase biases (MRTKLIB conf/igs/rnx2rtkp_ppp.toml).
const FLOAT_PPP: Pair = { ionosphere: 'dual-freq', ar: 'off' };

const isPpp = (mode: PositioningMode) => mode.startsWith('ppp-') && mode !== 'ppp-rtk';

function has(config: MrtkPostConfig, pair: Pair): boolean {
  return config.positioning.atmosphere.ionosphere === pair.ionosphere && config.ambiguityResolution.mode === pair.ar;
}

function withPair(config: MrtkPostConfig, { ionosphere, ar }: Pair): MrtkPostConfig {
  return {
    ...config,
    positioning: { ...config.positioning, atmosphere: { ...config.positioning.atmosphere, ionosphere } },
    ambiguityResolution: { ...config.ambiguityResolution, mode: ar },
  };
}

/**
 * `config` with another mode or correction source picked in the form.
 *
 * The form's default ionosphere and AR mode are for RTK; mrtk refuses them
 * with igs. So they become float PPP when igs comes in, and the defaults
 * again when PPP is left: else RTK would silently run without AR after PPP
 * was only tried out. Any other values are a choice and stay.
 */
export function changeCorrectionSource(
  config: MrtkPostConfig,
  change: { positioningMode: PositioningMode } | { correction: CorrectionProvider },
): MrtkPostConfig {
  const from = config.positioning;
  const next = { ...config, positioning: withCorrectionSource(from, change) };
  const to = next.positioning;
  if (to.correction === 'igs' && from.correction !== 'igs' && has(config, FORM_DEFAULT)) return withPair(next, FLOAT_PPP);
  if (isPpp(from.positioningMode) && !isPpp(to.positioningMode) && has(config, FLOAT_PPP)) return withPair(next, FORM_DEFAULT);
  return next;
}

/**
 * What to change so that mrtk accepts the configuration, or null; the
 * section of the form is in parentheses. Mirrors
 * the checks of resolve_correction() in MRTKLIB src/pos/mrtk_opt.c (v0.7.21)
 * that the form's options do not already rule out.
 */
export function correctionConflict(config: MrtkPostConfig): string | null {
  const p = config.positioning;
  if (!isPpp(p.positioningMode)) return null;
  const arOn = config.ambiguityResolution.mode !== 'off';

  if (p.correction === 'igs' && arOn && p.atmosphere.ionosphere !== 'est-stec') {
    return 'IGS with AR on needs Ionosphere (Mode) set to Estimate STEC. Set it, or set AR Mode (AR) to OFF.';
  }
  if (p.correction === 'southpan-pvs') {
    const sig = config.signalSelection;
    const needs: string[] = [];
    if (arOn) needs.push('AR Mode (AR) OFF');
    if (p.frequency === 'l1') needs.push('two frequencies or more (Mode)');
    if (p.constellations.gps && sig.gps !== 'L1/L5') needs.push('GPS signals L1/L5 (Method)');
    if (p.constellations.galileo && sig.galileo !== 'E1/E5a') needs.push('Galileo signals E1/E5a (Method)');
    if (needs.length) return `SouthPAN PVS needs ${needs.join(', ')}.`;
  }
  return null;
}
