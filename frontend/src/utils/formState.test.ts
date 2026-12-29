import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MRTK_POST_CONFIG as D,
  EPHEMERIS_BY_CORRECTION,
  validCorrections,
  validEphemeris,
  withCorrectionSource,
  type MrtkPostConfig,
  type PositioningMode,
} from '../types/mrtkPostConfig';
import { configToBackend } from './configToBackend';
import { deserializeFormState, readFormState } from './formState';
import { tomlToConfig } from './tomlImport';

type P = MrtkPostConfig['positioning'];
type Dict = Record<string, unknown>;

/** Form state as every UI before v0.5.2 stored it. */
function oldState(p: Partial<P>, alpha = '0.1%', drop: string[] = []): Dict {
  const positioning: Dict = {
    ...D.positioning, ...p,
    corrections: { ...D.positioning.corrections, excludeQzsRef: false },
  };
  for (const k of drop) delete positioning[k];
  return {
    ...D, positioning,
    ambiguityResolution: { ...D.ambiguityResolution, thresholds: { ...D.ambiguityResolution.thresholds, alpha } },
  };
}

function oldToml(mode: string, alpha: string, marker = true): Dict {
  return {
    positioning: { mode, ...(marker ? { corrections: { exclude_qzs_ref: false } } : {}) },
    ambiguity_resolution: { thresholds: { alpha } },
  };
}

const alphaOf = (c: MrtkPostConfig) => c.ambiguityResolution.thresholds.alpha;

describe('AR significance level of configurations for MRTKLIB 0.7.19 or older (#267)', () => {
  const CASES: [string, PositioningMode, string, string, string][] = [
    ['PPP-RTK used 5% for 0.1%', 'ppp-rtk', 'ppp-rtk', '0.1%', '5%'],
    ['another mode', 'kinematic', 'kinematic', '0.1%', '5%'],
    ['VRS-RTK applied 0.1%', 'vrs-rtk', 'vrs-rtk', '0.1%', '0.1%'],
    ['another level', 'ppp-rtk', 'ppp-rtk', '10%', '10%'],
  ];

  it.each(CASES)('%s', (_name, mode, tomlMode, alpha, want) => {
    expect(alphaOf(tomlToConfig(oldToml(tomlMode, alpha)))).toBe(want);
    expect(alphaOf(readFormState(oldState({ positioningMode: mode }, alpha)))).toBe(want);
    // A preset from before #230 goes through tomlToConfig, the browser state not.
    expect(alphaOf(tomlToConfig(oldState({ positioningMode: mode }, alpha)))).toBe(want);
    expect(alphaOf(deserializeFormState(JSON.stringify(oldState({ positioningMode: mode }, alpha))))).toBe(want);
  });

  it('keeps 0.1% in a configuration of this version: it was chosen', () => {
    expect(alphaOf(tomlToConfig(oldToml('ppp-rtk', '0.1%', false)))).toBe('0.1%');
  });

  it('converts once: 0.1% chosen afterwards survives a reload', () => {
    const c = readFormState(oldState({ positioningMode: 'ppp-rtk' }));
    expect(c.positioning.corrections).not.toHaveProperty('excludeQzsRef');
    c.ambiguityResolution.thresholds.alpha = '0.1%';
    expect(alphaOf(deserializeFormState(JSON.stringify(c)))).toBe('0.1%');
  });

  it('drops exclude_qzs_ref instead of keeping it as an unknown key', () => {
    const c = tomlToConfig(oldToml('ppp-rtk', '0.1%'));
    expect(c.extraToml).toEqual({});
    expect(JSON.stringify(configToBackend(c))).not.toContain('exclude_qzs_ref');
  });

  it('defaults to 5%', () => {
    expect(alphaOf(D)).toBe('5%');
    expect(alphaOf(tomlToConfig({ positioning: { mode: 'ppp-rtk' } }))).toBe('5%');
  });
});

describe('correction source and ephemeris when read (#267)', () => {
  const pair = (c: MrtkPostConfig) => [c.positioning.correction, c.positioning.ephemerisOption];

  // mode, correction, satellite_ephemeris -> what the form has
  it.each([
    ['ppp-kine', 'igs', 'brdc', 'igs', 'precise'],
    // An RTCM-SSR stream: gave the igs-rts solution up to v0.7.19
    ['ppp-kine', 'igs', 'brdc+ssrapc', 'igs-rts', 'broadcast+ssrapc'],
    ['ppp-static', 'igs', 'brdc+ssrcom', 'igs-rts', 'broadcast+ssrcom'],
    ['ppp-kine', 'qzs-madoca', 'precise', 'qzs-madoca', 'broadcast+ssrapc'],
    ['ppp-kine', 'qzs-madoca', 'brdc', 'qzs-madoca', 'broadcast+ssrapc'],
    ['ppp-kine', 'igs-rts', 'brdc+ssrcom', 'igs-rts', 'broadcast+ssrcom'],
    ['ppp-kine', 'gal-has', 'brdc+ssrcom', 'gal-has', 'broadcast+ssrapc'],
    ['ppp-rtk', 'qzs-clas', 'brdc', 'qzs-clas', 'broadcast+ssrapc'],
    ['vrs-rtk', 'qzs-clas', 'brdc+ssrapc', 'qzs-clas', 'broadcast'],
    ['vrs-rtk', 'qzs-clas', 'precise', 'qzs-clas', 'precise'],
    ['kinematic', 'none', 'brdc+sbas', 'none', 'broadcast+sbas'],
    // Inferred as in MRTKLIB when `correction` is missing
    ['ppp-kine', undefined, 'precise', 'igs', 'precise'],
    ['ppp-static', undefined, 'brdc+ssrapc', 'qzs-madoca', 'broadcast+ssrapc'],
    ['ppp-static', undefined, undefined, 'qzs-madoca', 'broadcast+ssrapc'],
    ['ppp-rtk', undefined, 'brdc+ssrapc', 'qzs-clas', 'broadcast+ssrapc'],
    ['static', undefined, 'precise', 'none', 'precise'],
    // Not valid for the mode
    ['ppp-kine', 'none', 'brdc+ssrapc', 'qzs-madoca', 'broadcast+ssrapc'],
  ])('%s, %s, %s', (mode, correction, satellite_ephemeris, wantCorr, wantEph) => {
    const positioning: Dict = { mode };
    if (correction) positioning.correction = correction;
    if (satellite_ephemeris) positioning.satellite_ephemeris = satellite_ephemeris;
    expect(pair(tomlToConfig({ positioning }))).toEqual([wantCorr, wantEph]);
  });

  it('applies to the state kept by the browser too', () => {
    const read = (p: Partial<P>, drop: string[] = []) =>
      pair(deserializeFormState(JSON.stringify(oldState(p, '5%', drop))));
    expect(read({ positioningMode: 'ppp-kinematic', correction: 'igs' })).toEqual(['igs', 'precise']);
    // Stored before the form had a correction source
    expect(read({ positioningMode: 'ppp-kinematic', ephemerisOption: 'broadcast+ssrapc' }, ['correction']))
      .toEqual(['qzs-madoca', 'broadcast+ssrapc']);
  });

  it('has MRTKLIB\'s default mode, and keeps the mode the browser stored', () => {
    expect(D.positioning.positioningMode).toBe('single');
    expect(tomlToConfig({ positioning: { elevation_mask: 10 } }).positioning.positioningMode).toBe('single');
    expect(deserializeFormState(JSON.stringify(oldState({ positioningMode: 'kinematic' }))).positioning.positioningMode).toBe('kinematic');
  });

  it('fills fields an older UI did not store', () => {
    const positioning: Dict = { ...D.positioning };
    delete positioning.bds2Sats;
    expect(deserializeFormState(JSON.stringify({ ...D, positioning }))).toEqual(D);
  });

  it.each([undefined, '{', 'null', '3'])('gives the defaults for %s', (v) => {
    expect(deserializeFormState(v)).toEqual(D);
  });
});

describe('withCorrectionSource', () => {
  const at = (positioningMode: PositioningMode, correction: P['correction'], ephemerisOption: P['ephemerisOption']) =>
    ({ positioningMode, correction, ephemerisOption });

  it('gives a pair MRTKLIB accepts for every change', () => {
    const modes: PositioningMode[] = ['single', 'kinematic', 'ppp-kinematic', 'ppp-static', 'ppp-fixed', 'ppp-rtk', 'vrs-rtk'];
    for (const from of modes) for (const corr of validCorrections(from)) for (const eph of validEphemeris(from, corr)) {
      const all = [
        ...modes.map((positioningMode) => withCorrectionSource(at(from, corr, eph), { positioningMode })),
        ...validCorrections(from).map((correction) => withCorrectionSource(at(from, corr, eph), { correction })),
      ];
      for (const p of all) {
        expect(validCorrections(p.positioningMode)).toContain(p.correction);
        expect(validEphemeris(p.positioningMode, p.correction)).toContain(p.ephemerisOption);
      }
    }
  });

  it('returns to broadcast when PPP is only tried out', () => {
    const ppp = withCorrectionSource(at('kinematic', 'none', 'broadcast'), { positioningMode: 'ppp-kinematic' });
    expect(ppp).toEqual(at('ppp-kinematic', 'igs', 'precise'));
    expect(withCorrectionSource(ppp, { positioningMode: 'kinematic' })).toEqual(at('kinematic', 'none', 'broadcast'));
  });

  it('keeps a choice the change does not affect', () => {
    expect(withCorrectionSource(at('kinematic', 'none', 'precise'), { positioningMode: 'static' }).ephemerisOption).toBe('precise');
    expect(withCorrectionSource(at('kinematic', 'none', 'precise'), { positioningMode: 'vrs-rtk' }).ephemerisOption).toBe('precise');
    expect(withCorrectionSource(at('ppp-static', 'igs-rts', 'broadcast+ssrcom'), { positioningMode: 'ppp-kinematic' }).ephemerisOption)
      .toBe('broadcast+ssrcom');
  });

  it('has a default for every correction source', () => {
    for (const v of Object.values(EPHEMERIS_BY_CORRECTION)) expect(v.length).toBeGreaterThan(0);
  });
});

describe('keys that got a field (#248)', () => {
  const stored = (extraToml: unknown) => {
    const c = structuredClone(D) as unknown as Record<string, Record<string, unknown>>;
    delete c.rejection.codeInnovation;
    delete (c.kalmanFilter.measurementError as Record<string, unknown>).semicodelessCodeFactor;
    return { ...c, extraToml };
  };

  it('moves them from the kept TOML keys into the form', () => {
    const c = readFormState(stored({
      rejection: { code_innovation: 0, future: 1 },
      kalman_filter: { measurement_error: { semicodeless_code_factor: 1.5 }, future: 2 },
    }));
    expect(c.rejection.codeInnovation).toBe(0);
    expect(c.kalmanFilter.measurementError.semicodelessCodeFactor).toBe(1.5);
    expect(c.extraToml).toEqual({ rejection: { future: 1 }, kalman_filter: { future: 2 } });
  });

  it('leaves a configuration without them alone', () => {
    const c = readFormState(stored({ future_table: { on: true } }));
    expect(c.rejection.codeInnovation).toBeNull();
    expect(c.kalmanFilter.measurementError.semicodelessCodeFactor).toBe(1);
    expect(c.extraToml).toEqual({ future_table: { on: true } });
  });

  it('reads them from a TOML; negative is not set, as in mrtk', () => {
    const c = tomlToConfig({ rejection: { code_innovation: -1 }, kalman_filter: { measurement_error: { semicodeless_code_factor: 2 } } });
    expect(c.rejection.codeInnovation).toBeNull();
    expect(c.kalmanFilter.measurementError.semicodelessCodeFactor).toBe(2);
    expect(c.extraToml).toEqual({});
  });
});
