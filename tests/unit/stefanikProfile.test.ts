import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { stefanikAxis, stefanikPlan, stefanikProfile } from '../../src/world/stefanikProfile';

const dmr = decodeTerrain(readFileSync('public/data/terrain.bin'));
const terrain = { waterLevelAsl: dmr.waterLevelAsl, heightAt: (x: number, z: number) => sampleHeight(dmr, x, z) };
const { deckAt } = stefanikProfile(terrain);
const { point, lateral, station } = stefanikAxis;
const bpv = (s: number, u: number) => {
  const y = deckAt(...point(s, u));
  if (y === null) throw Error(`Chybí horní úroveň v s = ${s}, u = ${u}`);
  return y + terrain.waterLevelAsl;
};

describe('Štefánikův most – návrh společné nivelety', () => {
  it('měří od jižního čela, východ je kladný, výška je relativní k datu hry', () => {
    expect(point(0, 0)).toEqual([427.7, -611.3]);
    expect(point(143, 0)[0]).toBeCloseTo(406.25);
    expect(point(143, 0)[1]).toBeCloseTo(-752.68);
    expect(lateral(430, -611.3)).toBeGreaterThan(0);
    expect(station(...point(260, 12))).toBeCloseTo(260, 9);
    const other = stefanikProfile({ waterLevelAsl: 180, heightAt: () => { throw Error('Čtení dna'); } });
    expect(other.deckAt(...point(143, -10))).toBeCloseTo(15.35);
  });

  it('nepřebírá horní obálku ani propad terénu; respektuje řezy vozovek, kolejí DI a okrajů ZPS', () => {
    // Meze zahrnují příčný sklon v podkladu; návrh má napříč jednu výšku.
    for (const [s, u, h] of [
      [0, -6.34, 192.34], [0, 6.1, 192.52], [47, -6.21, 193.54], [47, 1.89, 193.75],
      [143, -1.25, 195.42], [210, 6.22, 196.07], [244, 1.65, 196.58], [252, -6.85, 196.52],
      [268, 5.32, 196.65], [47.1, -8.9, 193.58], [147.5, 9.4, 195.32], [260.5, -15, 196.7],
    ]) expect(Math.abs(bpv(s, u) - h)).toBeLessThan(0.13);
  });

  it('nemá příčné schody ani skoky mezi zlomy', () => {
    for (const s of stefanikPlan.knots.map(([s]) => s).filter(s => s >= 0 && s <= 268)) {
      for (const u of [-10.8, -6, -1.3, 1.8, 6, 10.6]) {
        expect(bpv(s, u)).toBeCloseTo(bpv(s, 0), 9);
        expect(Math.abs(bpv(s + 0.001, u) - bpv(s - 0.001, u)) / 0.002).toBeLessThan(0.027);
      }
    }
    for (let s = -8; s < 278; s++) {
      const rise = bpv(s + 1, 0) - bpv(s, 0);
      expect(rise).toBeGreaterThanOrEqual(0);
      expect(rise).toBeLessThan(0.027);
    }
  });

  it('pokrývá uzly obou směrů, chodníků, kolejí a severních odbočení v datech hry', () => {
    const base = decodeBase(readFileSync('public/data/world/base.bin'));
    const tile = decodeTile(readFileSync('public/data/world/t_0_-2.bin'));
    const ids = new Set([905486584, 905531150, 905531149, 144075033, 128721101, 941507322,
      141493866, 141493871, 416050980, 1488761474, 416051000, 416051005, 475364624, 475364625,
      475364626, 475364627, 22897819, 416050984, 905525706, 22897803, 905486589, 4646433]);
    for (const { id, p } of [...base.bridges, ...base.bridgeRails, ...tile.roads, ...tile.rails]) {
      if (!ids.delete(id)) continue;
      for (let i = 0; i < p.length; i += 2) expect(deckAt(p[i], p[i + 1]), String(id)).not.toBeNull();
    }
    expect([...ids]).toEqual([]);
  });

  it('napojuje oba konce i boční větve na skutečný DMR a mimo obrys nic nenabízí', () => {
    const p = stefanikPlan;
    for (const u of [-10, 0, 10]) {
      for (const [s, sign] of [[p.south, -1], [p.north + p.skew * u, 1]]) {
        const xy = point(s - sign * 0.001, u);
        expect(deckAt(...xy)).toBeCloseTo(terrain.heightAt(...xy), 5);
        expect(deckAt(...point(s + sign * 0.001, u))).toBeNull();
      }
    }
    for (const sign of [-1, 1]) {
      const u = sign * p.side, s = 275 + p.skew * u;
      const xy = point(s, u - sign * 0.001);
      expect(deckAt(...xy)).toBeCloseTo(terrain.heightAt(...xy), 5);
      expect(deckAt(...point(s, u + sign * 0.001))).toBeNull();
      expect(deckAt(...point(143, 13 * sign))).toBeNull();
      expect(deckAt(...point(258 + p.skew * sign * 34, sign * 34))).toBeNull();
    }
  });

  it('dovede i odbočující koleje k terénu po obou nábřežích bez ztráty horní úrovně', () => {
    const { rails } = decodeTile(readFileSync('public/data/world/t_0_-2.bin'));
    for (const id of [22897820, 30079447, 32548470, 416050990]) {
      const rail = rails.find(r => r.id === id);
      if (!rail) throw Error(`Chybí kolej ${id}`);
      const p = rail.p;
      let previous: number | undefined, peak = 0, on = false, off = false;
      for (let i = 2; i < p.length; i += 2) {
        const x = p[i - 2], z = p[i - 1], dx = p[i] - x, dz = p[i + 1] - z;
        const n = Math.ceil(Math.hypot(dx, dz) * 4);
        for (let j = 0; j <= n; j++) {
          const a = x + dx * j / n, b = z + dz * j / n;
          if (Math.abs(lateral(a, b)) > 93) continue;
          const deck = deckAt(a, b);
          if (deck === null) off = true;
          else on = true;
          const y = deck ?? terrain.heightAt(a, b);
          if (previous !== undefined) peak = Math.max(peak, Math.abs(y - previous));
          previous = y;
        }
      }
      expect(on && off, String(id)).toBe(true);
      expect(peak).toBeLessThan(0.04);
    }
  });

  it('nevyplní spodní komunikace ani plavební pole násypem', () => {
    for (const [s, slope] of [[28.7, -0.115], [259.8, 0.11]]) {
      for (let u = -12; u <= 12; u++) {
        const xy = point(s + u * slope, u);
        const before = terrain.heightAt(...xy);
        expect(deckAt(...xy)! - 1.4 - before).toBeGreaterThan(3.9);
        expect(terrain.heightAt(...xy)).toBe(before);
      }
    }
    expect(deckAt(...point(147.85, 0))! - 1.4).toBeGreaterThan(8.8);
  });
});
