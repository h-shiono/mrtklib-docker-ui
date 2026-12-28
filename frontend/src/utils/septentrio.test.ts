import { describe, expect, it } from 'vitest';
import { presetSelection, SEPTENTRIO_PRESETS } from './septentrio';
import { SBF_CATALOG } from './sbfCatalog';

const NAV = /Nav\d?$/;
const nav = (blocks: string[]) => blocks.filter((b) => NAV.test(b)).sort();

describe('presetSelection', () => {
  it('outputs the ephemerides of every constellation the MADOCA-PPP preset positions with', () => {
    for (const model of ['mosaic-G5', 'mosaic-CLAS'] as const) {
      expect(nav(presetSelection('madoca', model).blocks))
        .toEqual(['BDSNav', 'GALNav', 'GLONav', 'GPSNav', 'QZSNav']);
    }
  });

  it('keeps CLAS to GPS, Galileo and QZSS', () => {
    for (const model of ['mosaic-G5', 'mosaic-CLAS'] as const) {
      expect(nav(presetSelection('clas', model).blocks)).toEqual(['GALNav', 'GPSNav', 'QZSNav']);
    }
  });

  it('checks only blocks the model has, each once', () => {
    for (const preset of SEPTENTRIO_PRESETS) {
      for (const model of preset.models) {
        const known = JSON.stringify(SBF_CATALOG[model]);
        const { blocks } = presetSelection(preset.id, model);
        expect(new Set(blocks).size).toBe(blocks.length);
        for (const b of blocks) expect(known, `${preset.id} ${model}`).toContain(`"${b}"`);
      }
    }
  });
});
