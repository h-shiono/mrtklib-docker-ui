import { describe, expect, it } from 'vitest';
import { DEFAULT_MRTK_POST_CONFIG as D, type MrtkPostConfig } from '../types/mrtkPostConfig';
import { changeCorrectionSource, correctionConflict } from './correctionSource';

type P = MrtkPostConfig['positioning'];
type Iono = P['atmosphere']['ionosphere'];
type Ar = MrtkPostConfig['ambiguityResolution']['mode'];

function cfg(p: Partial<P>, ionosphere: Iono, ar: Ar, rest: Partial<MrtkPostConfig> = {}): MrtkPostConfig {
  return {
    ...D, ...rest,
    positioning: { ...D.positioning, ...p, atmosphere: { ...D.positioning.atmosphere, ionosphere } },
    ambiguityResolution: { ...D.ambiguityResolution, mode: ar },
  };
}
const pair = (c: MrtkPostConfig) => [c.positioning.atmosphere.ionosphere, c.ambiguityResolution.mode];

describe('changeCorrectionSource (#274)', () => {
  it.each(['ppp-kinematic', 'ppp-static', 'ppp-fixed'] as const)('a new %s configuration is float PPP that mrtk accepts', (mode) => {
    const c = changeCorrectionSource(D, { positioningMode: mode });
    expect(c.positioning.correction).toBe('igs');
    expect(pair(c)).toEqual(['dual-freq', 'off']);
    expect(correctionConflict(c)).toBeNull();
  });

  it('gives the defaults back when PPP is left, whatever source was tried', () => {
    const ppp = changeCorrectionSource(D, { positioningMode: 'ppp-kinematic' });
    const madoca = changeCorrectionSource(ppp, { correction: 'qzs-madoca' });
    expect(pair(madoca)).toEqual(['dual-freq', 'off']);
    for (const from of [ppp, madoca]) {
      expect(changeCorrectionSource(from, { positioningMode: D.positioning.positioningMode })).toEqual(D);
      expect(pair(changeCorrectionSource(from, { positioningMode: 'ppp-rtk' }))).toEqual(['broadcast', 'continuous']);
    }
  });

  it.each<[string, Iono, Ar]>([
    ['ionosphere chosen', 'est-stec', 'continuous'],
    ['AR mode chosen', 'broadcast', 'fix-and-hold'],
    ['both chosen', 'est-adaptive', 'instantaneous'],
  ])('keeps the values: %s', (_name, iono, ar) => {
    const ppp = changeCorrectionSource(cfg({}, iono, ar), { positioningMode: 'ppp-static' });
    expect(pair(ppp)).toEqual([iono, ar]);
    expect(pair(changeCorrectionSource(ppp, { positioningMode: 'static' }))).toEqual([iono, ar]);
  });

  it('keeps them between the PPP modes', () => {
    const c = cfg({ positioningMode: 'ppp-static', correction: 'igs', ephemerisOption: 'precise' }, 'broadcast', 'continuous');
    expect(pair(changeCorrectionSource(c, { positioningMode: 'ppp-fixed' }))).toEqual(['broadcast', 'continuous']);
  });
});

describe('correctionConflict (#274)', () => {
  const igs: Partial<P> = { positioningMode: 'ppp-static', correction: 'igs', ephemerisOption: 'precise' };
  const pvs: Partial<P> = { positioningMode: 'ppp-kinematic', correction: 'southpan-pvs', ephemerisOption: 'broadcast+ssrapc' };
  const l5 = { signalSelection: { ...D.signalSelection, gps: 'L1/L5' } };

  it('igs: AR needs est-stec', () => {
    for (const ar of ['continuous', 'instantaneous', 'fix-and-hold', 'ppp-ar'] as const) {
      expect(correctionConflict(cfg(igs, 'dual-freq', ar))).toContain('Estimate STEC');
      expect(correctionConflict(cfg(igs, 'est-adaptive', ar))).toContain('Estimate STEC');
      expect(correctionConflict(cfg(igs, 'est-stec', ar))).toBeNull();
    }
    expect(correctionConflict(cfg(igs, 'broadcast', 'off'))).toBeNull();
  });

  it('southpan-pvs: float, two frequencies, L1/L5 and E1/E5a', () => {
    expect(correctionConflict(cfg(pvs, 'dual-freq', 'off', l5))).toBeNull();
    expect(correctionConflict(cfg(pvs, 'dual-freq', 'continuous', l5))).toBe('SouthPAN PVS needs AR Mode (AR) OFF.');
    expect(correctionConflict(cfg({ ...pvs, frequency: 'l1' }, 'dual-freq', 'off', l5))).toContain('two frequencies');
    expect(correctionConflict(cfg(pvs, 'dual-freq', 'off'))).toContain('GPS signals');
    const noGps = { ...pvs, constellations: { ...D.positioning.constellations, gps: false } };
    expect(correctionConflict(cfg(noGps, 'dual-freq', 'off'))).toBeNull();
  });

  it('says nothing for the other modes and sources', () => {
    expect(correctionConflict(D)).toBeNull();
    expect(correctionConflict(cfg({ ...igs, correction: 'qzs-madoca', ephemerisOption: 'broadcast+ssrapc' }, 'broadcast', 'continuous'))).toBeNull();
    expect(correctionConflict(cfg({ positioningMode: 'ppp-rtk', correction: 'qzs-clas' }, 'est-adaptive', 'fix-and-hold'))).toBeNull();
  });
});
