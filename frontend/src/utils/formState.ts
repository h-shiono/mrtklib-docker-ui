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

/** `code_innovation` as mrtk reads it: a negative value is "not set". */
export function optionalThreshold(v: unknown): number | null {
  return typeof v === 'number' && v >= 0 ? v : null;
}

/**
 * Keys that had no form field in an older version were kept in extraToml.
 * Move them into their fields: a key the form owns never comes from there,
 * and the form would show (and, for the factor, write) its default instead.
 */
function adoptExtraKeys(config: MrtkPostConfig): MrtkPostConfig {
  const extra = config.extraToml;
  if (!isPlainObject(extra)) return config;
  const rejection = isPlainObject(extra.rejection) ? { ...extra.rejection } : {};
  const kalman = isPlainObject(extra.kalman_filter) ? { ...extra.kalman_filter } : {};
  const measurement = isPlainObject(kalman.measurement_error) ? { ...kalman.measurement_error } : {};
  const factor = measurement.semicodeless_code_factor;
  if (!('code_innovation' in rejection) && factor === undefined) return config;

  const next = { ...config, extraToml: { ...extra } };
  if ('code_innovation' in rejection) {
    next.rejection = { ...config.rejection, codeInnovation: optionalThreshold(rejection.code_innovation) };
    delete rejection.code_innovation;
    next.extraToml.rejection = rejection;
  }
  if (factor !== undefined) {
    if (typeof factor === 'number') {
      next.kalmanFilter = {
        ...config.kalmanFilter,
        measurementError: { ...config.kalmanFilter.measurementError, semicodelessCodeFactor: factor },
      };
    }
    delete measurement.semicodeless_code_factor;
    kalman.measurement_error = measurement;
    if (Object.keys(measurement).length === 0) delete kalman.measurement_error;
    next.extraToml.kalman_filter = kalman;
  }
  for (const table of ['rejection', 'kalman_filter']) {
    const t = next.extraToml[table];
    if (isPlainObject(t) && Object.keys(t).length === 0) delete next.extraToml[table];
  }
  return next;
}

/** Form state (camelCase) saved by this or an older version of the UI. */
export function readFormState(stored: unknown): MrtkPostConfig {
  if (!isPlainObject(stored)) return DEFAULT_MRTK_POST_CONFIG;
  const pos = isPlainObject(stored.positioning) ? stored.positioning : {};
  const corr = isPlainObject(pos.corrections) ? pos.corrections : {};
  const legacy = 'excludeQzsRef' in corr;
  const config = adoptExtraKeys(withDefaults(DEFAULT_MRTK_POST_CONFIG, stored));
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
