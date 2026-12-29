import { describe, expect, it } from 'vitest';
import type { BuilderConfig, StreamType } from '../types/streamConfig';
import { generateRelayArgs, parseRelayArgs } from './streamArgs';

const INPUT = 'tcpcli://receiver:9000';

describe('parseRelayArgs → generateRelayArgs', () => {
  // A page reload rebuilds a running relay from its args, so a scheme mapped to
  // the wrong type would restart the relay with a different one (#255).
  it.each<[string, StreamType, string]>([
    ['ntrips://:secret@caster:2101/MOUNT', 'ntripsvr', ':secret@caster:2101/MOUNT'],
    ['ntripc://user:pass@:2101/MOUNT', 'ntripcas', 'user:pass@:2101/MOUNT'],
    ['ntripc://:2101/MOUNT', 'ntripcas', ':2101/MOUNT'],
    ['serial://ttyACM0:115200', 'serial', 'ttyACM0:115200'],
    ['tcpcli://host:9000', 'tcpcli', 'host:9000'],
    ['tcpsvr://:9001', 'tcpsvr', ':9001'],
    ['file:///workspace/out.ubx::T::S=1', 'file', '/workspace/out.ubx::T::S=1'],
  ])('keeps the output %s', (arg, type, path) => {
    const args = ['-in', INPUT, '-out', arg];
    const config = parseRelayArgs(args);

    expect(config.outputs).toEqual([expect.objectContaining({ type, path })]);
    expect(generateRelayArgs(config as BuilderConfig)).toEqual(args);
  });

  it('keeps an NTRIP client input and the order of several outputs', () => {
    const args = [
      '-in', 'ntrip://user:pass@caster:2101/MOUNT',
      '-out', 'ntrips://:secret@caster:2101/OUT',
      '-out', 'ntripc://:2102/OUT',
      '-out', 'tcpsvr://:9001',
    ];
    const config = parseRelayArgs(args);

    expect(config.input?.type).toBe('ntripcli');
    expect(config.outputs?.map((o) => o.type)).toEqual(['ntripsvr', 'ntripcas', 'tcpsvr']);
    expect(generateRelayArgs(config as BuilderConfig)).toEqual(args);
  });
});
