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

  // The receiver sends the decoded ephemerides only when they change, so a
  // program that connects later gets none of them for up to two hours.
  it.each([
    ['raw', ['GPSRawCA', 'GLORawCA', 'GALRawINAV', 'BDSRaw', 'QZSRawL1CA']],
    ['madoca', ['GPSRawCA', 'GLORawCA', 'GALRawINAV', 'BDSRaw', 'QZSRawL1CA']],
    ['clas', ['GPSRawCA', 'GALRawINAV', 'QZSRawL1CA']],
    ['has', ['GPSRawCA', 'GALRawINAV']],
    ['southpan', ['GPSRawCA', 'GALRawFNAV']],
  ] as const)('outputs the raw navigation messages, which repeat, for %s', (id, raw) => {
    for (const model of SEPTENTRIO_PRESETS.find((p) => p.id === id)!.models) {
      expect(presetSelection(id, model).blocks, model).toEqual(expect.arrayContaining([...raw]));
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
