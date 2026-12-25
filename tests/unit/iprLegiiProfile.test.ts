import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';
import { deckFrame } from '../../src/world/bridgeEdges';
import { HISTORIC_DECKS, LEGII, historicDeckProfile } from '../../src/world/historicBridgeLayout';
import { sampleHeight } from '../../src/world/heightfield';
import { legiiProfile, legiiStairs } from '../../src/world/iprLegiiProfile';
import { RiverMask } from '../../src/world/river';
import { readRiver } from '../../tools/lib/river-files.mjs';

const spec = HISTORIC_DECKS.find(d => d.name === LEGII)!;
const [ax, az] = toLocal(...spec.a);
const { ux, uz, length } = deckFrame(ax, az, ...toLocal(...spec.b));
const at = (s: number, u = 0): [number, number] => [ax + s * ux + u * uz, az + s * uz - u * ux];
const read = (file: string) => readFileSync('public/data/' + file);
const grid = decodeTerrain(read('terrain.bin'));
const ground = (x: number, z: number) => sampleHeight(grid, x, z);
const datum = grid.waterLevelAsl;
const deck = legiiProfile(datum, s => ground(...at(s)) + 0.06);

describe('Most Legií – DI a ZPS bez dlaždic IPR3', () => {
  it('napojí na ulice oba konce a neuplatní lokální hladinu ani DMR na pojezd', () => {
    const shifted = legiiProfile(datum + 1, () => 0);
    for (const s of [-8, 349]) expect(deck.height(s)).toBeCloseTo(ground(...at(s)) + 0.06);
    for (const [s, bpv] of [[31.634, 194.73], [142.02, 196.42], [284.04, 194.88], [315.407, 193.50]]) {
      expect(deck.height(s) + datum).toBeCloseTo(bpv);
      expect(shifted.height(s)).toBeCloseTo(deck.height(s) - 1);
    }
    for (let i = 1; i < deck.breaks.length; i++) {
      const a = deck.breaks[i - 1], b = deck.breaks[i];
      expect(b).toBeGreaterThan(a);
      expect(deck.height((a + b) / 2)).toBeCloseTo((deck.height(a) + deck.height(b)) / 2, 8);
    }
  });

  it('přiblíží obě ramena kontrolním řezům proti původnímu profilu #480', () => {
    const base = decodeBase(read('world/base.bin'));
    const river = new RiverMask(base.water, readRiver(), base.bbox);
    const old = historicDeckProfile(LEGII, length, river.levelAt(...at(length / 4)), s => ground(...at(s)) + 0.15);
    // Vrcholy os kolejí DI 1000420073052/3067, komunikace 1000414275217 a obou
    // hran ZPS 100021916577/1000205164634. Jedna deska, nikoli příčný sklon.
    for (const checks of [
      [[13.633, 194.19], [49.624, 195.27], [85.616, 196.02], [121.629, 196.34], [141.916, 196.42]],
      [[142.389, 196.42], [179.381, 195.79], [211.855, 196.07], [266.029, 195.24], [316.683, 193.5], [339.351, 193.36]],
    ]) {
      const error = (height: (s: number) => number) =>
        checks.reduce((sum, [s, h]) => sum + Math.abs(height(s) + datum - h), 0);
      expect(error(deck.height)).toBeLessThan(error(old.height));
    }
  });

  it('spojí jižní chodník přes zaměřenou podestu s oběma patami schodiště', () => {
    const { flights: [west, east, main], platform } = legiiStairs(at, deck.height, datum, ground);
    expect(platform.ha + datum).toBeCloseTo(190.46);
    expect(main.ha).toBe(platform.ha);
    expect(main.hb + datum).toBeCloseTo(196.42, 1);
    expect(Math.hypot(main.bx - ax - ux * 141.305, main.bz - az - uz * 141.305)).toBeCloseTo(spec.hw);
    expect(Math.hypot(main.ax - platform.ax, main.az - platform.az)).toBeCloseTo(Math.hypot(main.hw, platform.hw));
    for (const [run, x, z] of [[west, platform.ax, platform.az], [east, platform.bx, platform.bz]] as const) {
      expect(run.ha).toBeCloseTo(ground(run.ax, run.az));
      expect([run.bx, run.bz, run.hb]).toEqual([x, z, platform.ha]);
    }
  });
});
