// Option metadata — single source of truth for labels, tooltips, and docs anchors.

export interface OptionMeta {
  label: string;
  description?: string;
  docsAnchor: string;
  modes?: string[];
}

export const DOCS_BASE =
  'https://h-shiono.github.io/MRTKLIB/reference/config-options/';

// Mode abbreviation sets (from reference "Mode Abbreviations" table).
// SSR2OSR and VRS are future modes not yet in the PositioningMode union;
// they are included here so that option metadata is ready when support lands.
export const MODE_SETS = {
  ALL:     null,
  SPP:     ['single'],
  DGPS:    ['dgps'],
  RTK:     ['kinematic', 'static', 'moving-base', 'fixed'],
  PPP:     ['ppp-kinematic', 'ppp-static', 'ppp-fixed'],
  PPP_RTK: ['ppp-rtk'],
  SSR2OSR: ['ssr2osr', 'ssr2osr-fixed'],
  VRS:     ['vrs-rtk'],
} as const;

function modes(...sets: (readonly string[] | null)[]): string[] | undefined {
  const flat = sets.flatMap(s => s ?? []);
  return flat.length > 0 ? flat : undefined;
}

const OPTION_META_DEF = {

  // ── [positioning] ─────────────────────────────────────────────
  'positioning.mode': {
    label: 'Positioning Mode',
    docsAnchor: '#positioning',
  },
  'positioning.spp.ignore_chi_error': {
    label: 'Ignore Chi Error',
    description:
      'Skip the chi-square test on the single-point (SPP) solution used to ' +
      'seed the filter. Enable when the SPP chi-square check is too strict.',
    docsAnchor: '#positioning-spp',
  },
  'positioning.correction': {
    label: 'Correction',
    description:
      'SSR/PPP correction provider. PPP: igs, igs-rts, qzs-madoca, gal-has, ' +
      'bds-b2b, southpan-pvs. Satellite Ephemeris follows it. ' +
      'bds-b2b (BeiDou PPP-B2b): float PPP, BeiDou-3 only; post needs the .b2b ' +
      'file from mrtk l6extract and a RINEX 4 nav with CNV1 records; real time ' +
      'takes SBF BDSRawB2b + BDSCNav1. ' +
      'southpan-pvs (SouthPAN PVS, DFMC L5 MT32 of GEO PRN 122): float PPP ' +
      'only — needs brdc+ssrapc, Frequencies L1+2, AR off, Solution Type ' +
      'forward, Signals GPS L1/L5 + Galileo E1/E5a; post needs the .sbs file ' +
      '(mrtk convert -s), real time takes SBF GEORawL5. ' +
      'gal-has / bds-b2b / southpan-pvs ignore .rtcm3 and L6E correction files. ' +
      'PPP-RTK / VRS-RTK: qzs-clas (CLAS). RTK/relative modes: none.',
    docsAnchor: '#positioning',
  },
  'positioning.bds2_sats': {
    label: 'BDS-2 Sats',
    description:
      'BeiDou satellites in PRN 1-18 that are BDS-2 (space-separated, ranges ' +
      'allowed: "C09 C10", "C01-C18"). Since the BeiDou PRN reassignment of ' +
      '2026-04-10..21, BDS-3 also uses PRN 1-18. Use C09 C10 for data after ' +
      '2026-04-21 and C01-C18 for data before 2026-04-10. Empty = no BDS-2 ' +
      '(written as [], the MRTKLIB default).',
    docsAnchor: '#positioning',
  },
  'positioning.bds_geo_sats': {
    label: 'BDS-3 GEO Sats',
    description:
      'BeiDou-3 GEO satellites that transmit PPP-B2b (correction = bds-b2b). ' +
      'Empty = MRTKLIB default C01-C04 (since 2026-04-21). Use C59-C62 for ' +
      'data before 2026-04-17.',
    docsAnchor: '#positioning',
    modes: modes(MODE_SETS.PPP),
  },
  'positioning.frequency': {
    label: 'Frequencies',
    description:
      'Number of carrier frequency slots to use. ' +
      'CLAS PPP-RTK requires L1+2 (nf=2). ' +
      'Using L1+2+3 with CLAS adds the E5b slot without valid bias, ' +
      'causing false cycle slips on Galileo.',
    docsAnchor: '#positioning',
  },
  'positioning.corrections.gps_frequency': {
    label: 'GPS Frequency',
    description:
      'CLAS (PPP-RTK, VRS) frequency pair for GPS. auto: l1+l5 when the ' +
      'signals list has GPS L5 but not L2, l1 when it has L1 only, else the ' +
      'claslib default (L2).',
    docsAnchor: '#positioning-corrections',
  },
  'positioning.corrections.qzs_frequency': {
    label: 'QZS Frequency',
    description:
      'CLAS (PPP-RTK, VRS) frequency pair for QZSS. auto: l1+l5 when the ' +
      'signals list has QZS L5 but not L2, l1 when it has L1 only, else the ' +
      'claslib default (L2).',
    docsAnchor: '#positioning-corrections',
  },
  'positioning.solution_type': {
    label: 'Filter Direction',
    description:
      'Processing direction for post-processing. ' +
      'Combined runs forward then backward and merges results.',
    docsAnchor: '#positioning',
  },
  'positioning.elevation_mask': {
    label: 'Elevation Mask (deg)',
    description:
      'Satellites below this elevation angle are excluded from processing.',
    docsAnchor: '#positioning',
  },
  'positioning.dynamics': {
    label: 'Receiver Dynamics',
    description:
      'Enable velocity/acceleration state estimation in the Kalman filter. ' +
      'Recommended for kinematic applications.',
    docsAnchor: '#positioning',
  },
  'positioning.satellite_ephemeris': {
    label: 'Satellite Ephemeris',
    description:
      'Orbit and clock source. It must match the correction source: ' +
      'Precise for IGS products, Broadcast+SSR APC for the PPP and PPP-RTK services ' +
      '(IGS-RTS and MADOCA also take SSR CoM), Broadcast or Precise for VRS-RTK.',
    docsAnchor: '#positioning',
  },

  // ── [positioning.atmosphere] ───────────────────────────────────
  'atmosphere.ionosphere': {
    label: 'Ionosphere',
    description:
      'Ionospheric correction model. ' +
      'PPP: dual-freq or est-stec. ' +
      'PPP-RTK: est-stec or est-adaptive. ' +
      'RTK: dual-freq (dual frequency) or brdc (Klobuchar).',
    docsAnchor: '#positioning-atmosphere',
  },
  'atmosphere.troposphere': {
    label: 'Troposphere',
    description:
      'Tropospheric correction model. ' +
      'PPP/PPP-RTK: est-ztd or est-ztdgrad. ' +
      'SPP/RTK: saas (Saastamoinen).',
    docsAnchor: '#positioning-atmosphere',
  },

  // ── [ambiguity_resolution] ────────────────────────────────────
  'ar.mode': {
    label: 'AR Mode',
    description:
      'Ambiguity resolution strategy. ' +
      'fix-and-hold applies integer constraints after first fix.',
    docsAnchor: '#ambiguity-resolution',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP, MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
  'ar.gps_ar': {
    label: 'GPS AR',
    description: 'Resolve GPS carrier-phase ambiguities (the primary AR system).',
    docsAnchor: '#ambiguity-resolution',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP, MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
  'ar.glonass_ar': {
    label: 'GLONASS AR',
    description: 'GLONASS ambiguity resolution. Requires GLONASS inter-channel bias calibration.',
    docsAnchor: '#ambiguity-resolution',
    modes: modes(MODE_SETS.RTK),
  },
  'ar.bds_ar': {
    label: 'BeiDou AR',
    docsAnchor: '#ambiguity-resolution',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP_RTK),
  },
  'ar.qzs_ar': {
    label: 'QZSS AR',
    docsAnchor: '#ambiguity-resolution',
    modes: modes(MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
  'ar.systems': {
    label: 'PPP-AR Systems',
    description:
      'Constellations that take part in PPP integer ambiguity resolution ' +
      '([ambiguity_resolution].systems bitmask). GLONASS is float-only. ' +
      'A system only fixes if the OSB product has phase biases for the ' +
      'processed signals.',
    docsAnchor: '#ambiguity-resolution',
    modes: modes(MODE_SETS.PPP),
  },

  'ar.bds3_igso_sats': {
    label: 'BDS-3 IGSO Sats',
    description:
      'BeiDou-3 IGSO satellites, never taken as the PPP-AR reference and ' +
      'excluded first in partial AR (e.g. C06-C08). Empty = MRTKLIB default ' +
      'C06-C08 (after the 2026-04 PRN reassignment). Use C38-C40 for data ' +
      'before 2026-04-10.',
    docsAnchor: '#ambiguity-resolution',
    modes: modes(MODE_SETS.PPP),
  },

  // ── [output] ─────────────────────────────────────────────────
  'output.clas_nmea_source_id': {
    label: 'CLAS NMEA Src ID',
    description:
      'PPP-RTK: write the CLAS L6 source as the NMEA GGA station id ' +
      '(P1*100 + P2*10 + F; P1/P2 = L6 PRN - 192 of channel 1/2, F = facility ' +
      '+ 1, 9 when the channels differ). Off writes 0000. MRTKLIB default: on. ' +
      'Only NMEA output carries it; the Result Viewer marks where it changes.',
    docsAnchor: '#output',
    modes: modes(MODE_SETS.PPP_RTK),
  },
  'output.max_solution_std': {
    label: 'Max Sol Std (m)',
    description:
      'Suppress output solutions whose standard deviation exceeds this ' +
      'value (m). 0 = no limit.',
    docsAnchor: '#output',
  },

  // ── [ambiguity_resolution.thresholds] ────────────────────────
  'ar.thresholds.ratio': {
    label: 'Ratio Threshold',
    description:
      'LAMBDA ratio test: 2nd-best / best integer candidate. ' +
      'Fix accepted when ratio exceeds this value. Typical: 3.0.',
    docsAnchor: '#ambiguity-resolution-thresholds',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP, MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
  'ar.thresholds.ratio1': {
    label: 'Ratio 1 (AR start threshold)',
    description:
      'In MADOCA-PPP: maximum 3D position std-dev (m) allowed before ' +
      'narrow-lane AR is attempted. AR is suppressed when position ' +
      'uncertainty exceeds this value.',
    docsAnchor: '#ambiguity-resolution-thresholds',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP, MODE_SETS.PPP_RTK),
  },
  'ar.thresholds.ratio5': {
    label: 'Ratio 5 (hold chi-sq threshold)',
    description: 'Chi-square threshold for hold-mode outlier validation.',
    docsAnchor: '#ambiguity-resolution-thresholds',
    modes: modes(MODE_SETS.PPP_RTK),
  },
  'ar.thresholds.ratio6': {
    label: 'Ratio 6 (fix chi-sq threshold)',
    description: 'Chi-square threshold for fix-mode outlier validation.',
    docsAnchor: '#ambiguity-resolution-thresholds',
    modes: modes(MODE_SETS.PPP_RTK),
  },
  'ar.thresholds.alpha': {
    label: 'AR Significance Level',
    description:
      'Significance level of the ratio test. ' +
      'A lower level needs a higher ratio to fix.',
    docsAnchor: '#ambiguity-resolution-thresholds',
    modes: modes(MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
  'ar.thresholds.elevation_mask': {
    label: 'AR Elevation Mask (deg)',
    description: 'Minimum satellite elevation for AR participation.',
    docsAnchor: '#ambiguity-resolution-thresholds',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
  'ar.thresholds.hold_elevation': {
    label: 'Hold Elevation Mask (deg)',
    description:
      'Minimum satellite elevation for fix-and-hold constraint application.',
    docsAnchor: '#ambiguity-resolution-thresholds',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },

  // ── [ambiguity_resolution.counters] ───────────────────────────
  'ar.counters.lock_count': {
    label: 'Lock Count (min)',
    description:
      'Minimum continuous lock count before a satellite participates in AR.',
    docsAnchor: '#ambiguity-resolution-counters',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
  'ar.counters.min_fix': {
    label: 'Min Fix Epochs',
    description: 'Minimum consecutive fix epochs before fix-and-hold activates.',
    docsAnchor: '#ambiguity-resolution-counters',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP_RTK),
  },
  'ar.counters.max_iterations': {
    label: 'Max LAMBDA Iterations',
    description: 'Maximum LAMBDA integer search iterations per epoch.',
    docsAnchor: '#ambiguity-resolution-counters',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP_RTK),
  },
  'ar.counters.out_count': {
    label: 'Outage Reset Count',
    description: 'Reset ambiguity states after this many consecutive outage epochs.',
    docsAnchor: '#ambiguity-resolution-counters',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },

  // ── [ambiguity_resolution.partial_ar] ────────────────────────
  'ar.partial_ar.min_ambiguities': {
    label: 'Min Ambiguities',
    description: 'Minimum ambiguities required for a partial AR attempt.',
    docsAnchor: '#ambiguity-resolution-partial-ar',
    modes: modes(MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
  'ar.partial_ar.max_excluded_sats': {
    label: 'Max Excluded Sats',
    description: 'Maximum satellites to exclude during partial AR rotation.',
    docsAnchor: '#ambiguity-resolution-partial-ar',
    modes: modes(MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
  'ar.partial_ar.min_fix_sats': {
    label: 'Min Fix Pairs',
    description: 'Minimum DD pairs for a valid fix. 0 = disabled.',
    docsAnchor: '#ambiguity-resolution-partial-ar',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP_RTK),
  },
  'ar.partial_ar.min_drop_sats': {
    label: 'Min Drop Pairs',
    description:
      'Minimum DD pairs before excluding the weakest satellite. 0 = disabled.',
    docsAnchor: '#ambiguity-resolution-partial-ar',
    modes: modes(MODE_SETS.RTK),
  },
  'ar.partial_ar.min_hold_sats': {
    label: 'Min Hold Pairs',
    description: 'Minimum DD pairs for fix-and-hold activation. 0 = no minimum.',
    docsAnchor: '#ambiguity-resolution-partial-ar',
    modes: modes(MODE_SETS.RTK),
  },
  'ar.partial_ar.ar_filter': {
    label: 'AR Filter',
    description:
      'Exclude newly-locked satellites that would degrade the AR ratio.',
    docsAnchor: '#ambiguity-resolution-partial-ar',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP_RTK),
  },

  // ── [rejection] ───────────────────────────────────────────────
  'rejection.innovation': {
    label: 'Innovation Threshold (m)',
    description:
      'Pre-fit residual rejection threshold. Observations exceeding this are excluded.',
    docsAnchor: '#rejection-criteria',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP),
  },
  'rejection.code_innovation': {
    label: 'Code Innovation Threshold (m)',
    description:
      'Innovation threshold for the pseudorange alone. Empty: same as Innovation ' +
      'Threshold. 0: no pseudorange test.',
    docsAnchor: '#rejection-criteria',
    modes: modes(MODE_SETS.DGPS, MODE_SETS.RTK),
  },
  'rejection.l1_l2_residual': {
    label: 'L1/L2 Residual (sigma)',
    docsAnchor: '#rejection-criteria',
    modes: modes(MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
  'rejection.dispersive': {
    label: 'Dispersive Residual (sigma)',
    description: 'Ionospheric residual rejection threshold.',
    docsAnchor: '#rejection-criteria',
    modes: modes(MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
  'rejection.non_dispersive': {
    label: 'Non-Dispersive Residual (sigma)',
    description: 'Geometric residual rejection threshold.',
    docsAnchor: '#rejection-criteria',
    modes: modes(MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
  'rejection.gdop': {
    label: 'Max GDOP',
    description: 'Solution is invalidated when GDOP exceeds this value.',
    docsAnchor: '#rejection-criteria',
  },

  // ── [slip_detection] ─────────────────────────────────────────
  'slip.threshold': {
    label: 'Slip Threshold — LG (m)',
    description:
      'Geometry-free combination cycle slip detection threshold. 0 = disabled.',
    docsAnchor: '#slip-detection',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP, MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
  'slip.doppler': {
    label: 'Slip Threshold — Doppler (cyc/s)',
    description:
      'Doppler-phase rate cycle slip detection threshold. 0 = disabled.',
    docsAnchor: '#slip-detection',
    modes: modes(MODE_SETS.RTK, MODE_SETS.PPP, MODE_SETS.PPP_RTK),
  },

  // ── [kalman_filter.measurement_error] ────────────────────────
  'kf.meas.code_phase_ratio_L1': {
    label: 'Code/Phase Ratio L1',
    description:
      'Code measurement error = phase error x ratio. Typical: 100.',
    docsAnchor: '#kalman-filter-measurement-error',
  },
  'kf.meas.code_phase_ratio_L2': {
    label: 'Code/Phase Ratio L2',
    docsAnchor: '#kalman-filter-measurement-error',
  },
  'kf.meas.code_phase_ratio_L5': {
    label: 'Code/Phase Ratio L5',
    docsAnchor: '#kalman-filter-measurement-error',
  },
  'kf.meas.phase': {
    label: 'Phase Error Base (m)',
    description:
      'Base carrier phase measurement error. ' +
      'Total error = phase + phase_elevation / sin(elevation).',
    docsAnchor: '#kalman-filter-measurement-error',
  },
  'kf.meas.phase_elevation': {
    label: 'Phase Error — Elevation (m)',
    description: 'Elevation-dependent carrier phase error coefficient.',
    docsAnchor: '#kalman-filter-measurement-error',
  },
  'kf.meas.phase_baseline': {
    label: 'Phase Error — Baseline (m/10km)',
    description:
      'Baseline-length-dependent phase error. Proportional to rover-base distance.',
    docsAnchor: '#kalman-filter-measurement-error',
    modes: modes(MODE_SETS.RTK),
  },
  'kf.meas.semicodeless_code_factor': {
    label: 'Semi-codeless Code Factor',
    description:
      'Multiplies the code error of GPS semi-codeless P(Y) signals (C1W, C2W, ...). ' +
      '1 = off. Raise it, for example to 1.5, only when C2W is clearly noisier than C1C ' +
      'in your data. Not used with Iono-Free LC.',
    docsAnchor: '#kalman-filter-measurement-error',
    modes: modes(MODE_SETS.PPP),
  },
  'kf.meas.ura_ratio': {
    label: 'URA Ratio',
    description:
      'User Range Accuracy scaling. Adjusts per-satellite weighting based on broadcast URA.',
    docsAnchor: '#kalman-filter-measurement-error',
    modes: modes(MODE_SETS.PPP),
  },

  // ── [kalman_filter.process_noise] ────────────────────────────
  'kf.pn.accel_h': {
    label: 'Accel. Noise — Horizontal (m/s2)',
    description: 'Horizontal acceleration process noise. Active when dynamics = true.',
    docsAnchor: '#kalman-filter-process-noise',
  },
  'kf.pn.accel_v': {
    label: 'Accel. Noise — Vertical (m/s2)',
    description: 'Vertical acceleration process noise. Active when dynamics = true.',
    docsAnchor: '#kalman-filter-process-noise',
  },
  'kf.pn.position': {
    label: 'Position (m)',
    description:
      'Fallback position process noise (horizontal & vertical combined). ' +
      'Used when Position H and Position V above are left at 0.',
    docsAnchor: '#kalman-filter-process-noise',
  },
  'kf.pn.iono_max': {
    label: 'Iono Noise Max (m)',
    description: 'Maximum ionospheric process noise clamp. Prevents excessive iono state growth.',
    docsAnchor: '#kalman-filter-process-noise',
    modes: modes(MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
  'kf.pn.ifb': {
    label: 'IFB Noise (m)',
    description: 'Inter-frequency bias process noise for multi-frequency PPP.',
    docsAnchor: '#kalman-filter-process-noise',
    modes: modes(MODE_SETS.PPP),
  },
  'kf.pn.clock_stability': {
    label: 'Clock Stability (s/s)',
    description: 'Receiver clock stability for PPP clock state prediction.',
    docsAnchor: '#kalman-filter-process-noise',
    modes: modes(MODE_SETS.PPP),
  },

  // ── [adaptive_filter] ─────────────────────────────────────────
  'adaptive.iono_forgetting': {
    label: 'Iono Forgetting Factor',
    description: 'Forgetting factor for ionospheric state (0-1). Lower = faster adaptation.',
    docsAnchor: '#adaptive-filter',
    modes: modes(MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
  'adaptive.pva_forgetting': {
    label: 'PVA Forgetting Factor',
    description: 'Forgetting factor for position/velocity/acceleration state.',
    docsAnchor: '#adaptive-filter',
    modes: modes(MODE_SETS.PPP_RTK, MODE_SETS.VRS),
  },
} satisfies Record<string, OptionMeta>;

export type OptionMetaKey = keyof typeof OPTION_META_DEF;
export const OPTION_META: Record<OptionMetaKey, OptionMeta> = OPTION_META_DEF;

/** The option's label as an accessible name, for a control whose visible label
 *  also holds a help button and so cannot be a `<label>`. */
export function optionName(key: OptionMetaKey): string {
  return OPTION_META[key]?.label ?? key;
}
