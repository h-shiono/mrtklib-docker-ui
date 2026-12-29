/**
 * Read a configuration that was not made by this version of the form: a TOML
 * (tomlImport.ts), a preset saved before #230, or the state the browser kept.
 * What the pinned MRTKLIB refuses, or reads in another way than the version
 * the configuration was written for, is changed here (#267).
 */

import {
  DEFAULT_MRTK_POST_CONFIG,
  coerceCorrection,
  coerceEphemeris,
  type MrtkPostConfig,
} from '../types/mrtkPostConfig';
import { withDefaults } from './withDefaults';

type AnyDict = Record<string, unknown>;

function isPlainObject(v: unknown): v is AnyDict {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export interface ReadInfo {
  /**
   * The configuration has `exclude_qzs_ref`. Every UI before v0.5.2 wrote it
   * and MRTKLIB dropped it in v0.7.20, so it marks a configuration written
   * for MRTKLIB v0.7.19 or older.
   */
  legacy: boolean;
  /** The configuration names a correction source; else it is inferred. */
  hasCorrection: boolean;
}

export function normalizeConfig(config: MrtkPostConfig, { legacy, hasCorrection }: ReadInfo): MrtkPostConfig {
  const p = config.positioning;
  const correction = coerceCorrection(p.positioningMode, hasCorrection ? p.correction : undefined, p.ephemerisOption);
  const ephemerisOption = coerceEphemeris(p.positioningMode, correction, p.ephemerisOption);

  // Up to v0.7.19 PPP-RTK took 0.1% (the UI's default) for "not set" and used
  // 5%; since v0.7.20 it applies it and may stop fixing. VRS-RTK always
  // applied it.
  const ar = config.ambiguityResolution;
  const alpha = legacy && p.positioningMode !== 'vrs-rtk' && ar.thresholds.alpha === '0.1%' ? '5%' : ar.thresholds.alpha;

  return {
    ...config,
    positioning: { ...p, correction, ephemerisOption },
    ambiguityResolution: { ...ar, thresholds: { ...ar.thresholds, alpha } },
  };
}

/** Form state (camelCase) saved by this or an older version of the UI. */
export function readFormState(stored: unknown): MrtkPostConfig {
  if (!isPlainObject(stored)) return DEFAULT_MRTK_POST_CONFIG;
  const pos = isPlainObject(stored.positioning) ? stored.positioning : {};
  const corr = isPlainObject(pos.corrections) ? pos.corrections : {};
  const legacy = 'excludeQzsRef' in corr;
  const config = withDefaults(DEFAULT_MRTK_POST_CONFIG, stored);
  if (legacy) {
    // withDefaults keeps stored keys the form no longer has. Left in, the
    // marker would turn a 0.1% chosen later into 5% on every reload.
    const corrections: MrtkPostConfig['positioning']['corrections'] & { excludeQzsRef?: unknown } = {
      ...config.positioning.corrections,
    };
    delete corrections.excludeQzsRef;
    config.positioning = { ...config.positioning, corrections };
  }
  return normalizeConfig(config, { legacy, hasCorrection: 'correction' in pos });
}

/** `deserialize` for the PP / RT config in Mantine `useLocalStorage`. */
export function deserializeFormState(value: string | undefined): MrtkPostConfig {
  if (value === undefined) return DEFAULT_MRTK_POST_CONFIG;
  try {
    return readFormState(JSON.parse(value));
  } catch {
    return DEFAULT_MRTK_POST_CONFIG;
  }
}
