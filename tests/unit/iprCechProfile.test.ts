import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';
import { bridgeLampFootprint } from '../../src/world/bridgeDecorationLayout';
import { deckFrame } from '../../src/world/bridgeEdges';
import { sampleHeight } from '../../src/world/heightfield';
import { HISTORIC_DECKS, historicLayout } from '../../src/world/historicBridgeLayout';
import { iprCechProfile } from '../../src/world/iprCechProfile';

const read = (file: string) => readFileSync('public/data/' + file);
const grid = decodeTerrain(read('terrain.bin'));
const terrain = { waterLevelAsl: grid.waterLevelAsl, heightAt: (x: number, z: number) => sampleHeight(grid, x, z) };
const spec = HISTORIC_DECKS[0], [ax, az] = toLocal(...spec.a);
const axis = { ax, az, hw: spec.hw, ...deckFrame(ax, az, ...toLocal(...spec.b)) };
const at = (s: number, u: number): [number, number] =>
  [ax + s * axis.ux + u * axis.uz, az + s * axis.uz - u * axis.ux];
const profile = iprCechProfile(axis, terrain);

describe('Čechův most · horní profil bez požadavků na dlaždice IPR', () => {
  it('odpovídá oběma osám DI, kolejím a kontrolním hranám ZPS v jejich XY', () => {
    // Místní s, u, Bpv. Kontrolní vrcholy, nikoli výšky horní obálky mostu.
    for (const [s, u, h] of [
      [-22.33, -5.5, 192.54], [-16.74, 6.4, 192.69], [1.78, -3.77, 193.25],
      [26.89, -3.74, 193.65], [91.63, 4.11, 194.85], [165.22, 3.9, 196.41],
      [172.66, -4.96, 196.44], [186.61, 0.32, 196.40],
      [-14.11, 2.14, 192.81], [0.54, -1.07, 193.09], [52.55, -1.33, 194.16],
      [81.39, 1.68, 194.78], [127.78, -1.68, 195.71], [142.15, 1.38, 196.01],
      [26.8, 5.71, 193.66], [91.23, -5.3, 194.88], [171.95, 5.13, 196.56],
    ]) {
      const y = profile.deckAt(...at(s, u));
      expect(y).not.toBeNull();
      expect(Math.abs(y! + grid.waterLevelAsl - h), 's=' + s).toBeLessThan(0.15);
    }
    for (const { x, z, station } of historicLayout(spec).lamps) {
      expect(profile.deckAt(x, z)).toBeCloseTo(profile.height(station), 6);
    }
  });

  it('východní sokly stojí na desce mimo osu chodníku 311105556 i s poloměrem chodce', () => {
    const { roads } = decodeTile(read('world/t_-1_-2.bin'));
    const { p } = roads.find((r) => r.id === 311105556)!;
    const lamps = historicLayout(spec).lamps.filter((l) => axis.offset(l.x, l.z) < 0);
    expect(lamps).toHaveLength(6);
    for (const lamp of lamps) {
      for (const [x, z] of bridgeLampFootprint(lamp, 0.28)) {
        expect(profile.deckAt(x, z)).not.toBeNull();
        for (let i = 2; i < p.length; i += 2) {
          const path = deckFrame(p[i - 2], p[i - 1], p[i], p[i + 1]);
          const u = path.station(x, z);
          if (u >= 0 && u <= path.length) expect(path.offset(x, z)).toBeLessThan(-0.35);
        }
      }
    }
  });

  it('vrací v každé ploše předmostí výšku vykresleného trojúhelníku', () => {
    for (const v of [profile.deck, profile.asphalt]) {
      let count = 0;
      for (let i = 0; i < v.length; i += 9) {
        const [x, y, z, a, b, c, d, e, f] = v.slice(i, i + 9);
        if ((c - z) * (d - x) - (a - x) * (f - z) <= 1e-6) continue; // stěny a podhled
        expect(profile.deckAt((x + a + d) / 3, (z + c + f) / 3)).toBeCloseTo((y + b + e) / 3, 6);
        count++;
      }
      expect(count).toBeGreaterThan(0);
    }
  });

  it('navazuje po obou kolejích přes výhybky a mimo nájezdy nepřebírá terén', () => {
    const { bridgeRails } = decodeBase(read('world/base.bin'));
    const { rails } = decodeTile(read('world/t_-1_-2.bin'));
    const ways = [...bridgeRails, ...rails.filter(r => !r.bridge)];
    for (const id of [1302757291, 1377439260, 475364602, 476507512, 475364605, 475364616,
      475364617, 476507514, 475364598, 475364599, 475364600, 475364608]) {
      const { p } = ways.find(w => w.id === id)!;
      let prev: number | null = null;
      for (let i = 2; i < p.length; i += 2) {
        const x = p[i - 2], z = p[i - 1], dx = p[i] - x, dz = p[i + 1] - z;
        const n = Math.ceil(Math.hypot(dx, dz) / 0.5);
        for (let j = 0; j <= n; j++) {
          const y = profile.deckAt(x + dx * j / n, z + dz * j / n);
          expect(y, String(id)).not.toBeNull();
          if (prev !== null) expect(Math.abs(y! - prev)).toBeLessThan(0.1);
          prev = y;
        }
      }
    }
    for (const s of [-34, 206]) {
      const p = at(s, 0);
      expect(profile.deckAt(...p)).toBeCloseTo(terrain.heightAt(...p), 6);
    }
    for (const p of [at(-35, 0), at(207, 0), at(84, 9), toLocal(...HISTORIC_DECKS[1].a)]) {
      expect(profile.deckAt(...p)).toBeNull();
    }
  });
});
