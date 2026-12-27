import { preparedTest } from '../lib/preparedTest';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import type { TerrainData } from '../../src/data/types';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { TramOverhead } from '../../src/transit/tramOverhead';
import { CONTACT_HEIGHT } from '../../src/transit/tramWireHeight';
import { subdivideTerrainWire, WIRE_TOLERANCE } from '../../src/transit/tramWireSubdivision';
import { sampleHeight } from '../../src/world/heightfield';
import { stefanikApproaches } from '../../src/world/stefanikApproaches';
import { stefanikAxis, stefanikPlan as plan, stefanikProfile } from '../../src/world/stefanikProfile';
import type { LoadedTile } from '../../src/world/WorldStream';

type Wire = Parameters<typeof subdivideTerrainWire>[1];
function grid(nx: number, values: number[]): TerrainData {
  return { x0: -10, z0: 0, cell: 10, nx, nz: values.length / nx, heights: new Float32Array(values), waterLevelAsl: 0 };
}
function terrainWire(d: TerrainData, x: number, z: number, u: number, v: number): Wire {
  return { a: [x, sampleHeight(d, x, z) + CONTACT_HEIGHT, z], b: [u, sampleHeight(d, u, v) + CONTACT_HEIGHT, v] };
}
function checkChain(original: Wire, parts: Wire[]) {
  expect(parts[0].a).toBe(original.a);
  expect(parts.at(-1)!.b).toBe(original.b);
  for (let i = 1; i < parts.length; i++) expect(parts[i].a).toBe(parts[i - 1].b);
}

describe('Dělení troleje nad bilineárním rastrem', () => {
  it('ponechá celou přímku přes více buněk, i když jde po hraně', () => {
    const d = grid(4, [0, 1, 2, 3, 0, 1, 2, 3]);
    const w = terrainWire(d, -10, 0, 20, 0);
    const r = subdivideTerrainWire(d, w)!;
    expect(r.before).toBeCloseTo(0, 12);
    expect(r.wires).toHaveLength(1);
    expect(r.wires[0]).toBe(w);
  });

  it('najde oba zlomy skryté před testem středu; výsledek má sdílené konce', () => {
    const d = grid(5, [0, 1, 0, -1, 0, 0, 1, 0, -1, 0]);
    const w = terrainWire(d, -10, 5, 30, 5);
    const r = subdivideTerrainWire(d, w)!;
    checkChain(w, r.wires);
    expect(r.before).toBeCloseTo(1);
    expect(r.after).toBeCloseTo(0);
    expect(r.wires.map(s => s.b[0])).toEqual([0, 20, 30]);
  });

  it('vrchol paraboly neleží na hraně ani v půli žádné buňky', () => {
    const d = grid(3, [0, -0.144, 0, -0.2784, 0, 0]);
    const w = terrainWire(d, -10, 0, 10, 10);
    // Odchylky na krajích a v půli první buňky: 0; 8,88; 7,2 cm.
    for (const line of [w, { a: w.b, b: w.a }]) {
      const r = subdivideTerrainWire(d, line)!;
      expect(r.before).toBeCloseTo(0.0888 + 0.072 ** 2 / (16 * 0.0528), 7);
      expect(r.wires).toHaveLength(2);
      expect(r.after).toBeCloseTo(0.0528);
      expect(r.wires[0].b).toEqual([0, CONTACT_HEIGHT + d.heights[1] / 2, 5]);
    }
  });

  it('v jediné buňce stačí tři stejně dlouhé tětivy; roh není dvojitý řez', () => {
    const d = grid(3, [0, 0, 0, 0, 2, 2, 0, 2, 2]);
    const w = terrainWire(d, -10, 0, 10, 20);
    const r = subdivideTerrainWire(d, w)!;
    checkChain(w, r.wires);
    expect(r.wires).toHaveLength(4);
    expect(r.wires[2].b).toEqual([0, 2 + CONTACT_HEIGHT, 10]);
    expect(r.after).toBeCloseTo(0.5 / 9);
  });

  it('šikmý přechod protne nejdřív řadu a pak sloupec, i opačně', () => {
    const d = grid(3, [0, 0, 1, 0, 0, 1, 1, 1, 2]);
    const w = terrainWire(d, -8, 8, 2, 18);
    const r = subdivideTerrainWire(d, w)!;
    const back = subdivideTerrainWire(d, { a: w.b, b: w.a })!;
    expect(r.wires.map(s => s.b[0])).toEqual([-6, 0, 2]);
    expect(back.wires.map(s => s.b[2])).toEqual([16, 10, 8]);
    expect(r.after).toBeCloseTo(0);
    expect(back.after).toBeCloseTo(0);
  });

  it('odmítne cizí výšku, nulovou délku, neplatná data a překročení obou mezí práce', () => {
    const d = grid(2, [0, 0, 0, 100]);
    const w = terrainWire(d, -10, 0, 0, 10);
    expect(subdivideTerrainWire(d, w)).toBeNull(); // přes 16 dílů
    expect(subdivideTerrainWire(d, { a: w.a, b: w.a })).toBeNull();
    expect(subdivideTerrainWire(d, { a: w.a, b: [0, 15, 0] })).toBeNull();
    const flat = grid(12, Array(24).fill(0));
    expect(subdivideTerrainWire(flat, terrainWire(flat, -10, 0, 100, 0))).toBeNull();
    d.heights[1] = NaN;
    expect(subdivideTerrainWire(d, w)).toBeNull();
  });
});

const dmr = decodeTerrain(readFileSync('public/data/terrain.bin'));
const terrain = { waterLevelAsl: dmr.waterLevelAsl, heightAt: (x: number, z: number) => sampleHeight(dmr, x, z) };
const { deckAt } = stefanikProfile(terrain);
const approaches = stefanikApproaches({ stefanikDeckAt: deckAt })!;
const profile = (p: Wire['a']) => deckAt(p[0], p[2]);
function load(tx: number, tz: number) {
  const data = decodeTile(readFileSync(`public/data/world/t_${tx}_${tz}.bin`));
  return { key: tx + ',' + tz, tx, tz, data } as LoadedTile;
}
const tiles = [load(0, -2), load(1, -2), load(0, -1)];

function fixture() {
  const loaded = new Set<LoadedTile>();
  const onTileLoaded: ((t: LoadedTile) => void)[] = [], onTileUnloaded: typeof onTileLoaded = [];
  const oh = new TramOverhead({
    terrain, world: { onTileLoaded, onTileUnloaded, tilesNear: () => loaded, forEachTile: () => {} },
  } as unknown as GameCtx, approaches);
  function add(t: LoadedTile) {
    loaded.add(t);
    onTileLoaded.forEach(f => f(t));
    const input = oh['tiles'].get(t.key)!;
    const output = input.flatMap(w => {
      if (profile(w.a) !== null || profile(w.b) !== null) return [w];
      const result = subdivideTerrainWire(dmr, w)!;
      checkChain(w, result.wires);
      expect(result.after).toBeLessThanOrEqual(WIRE_TOLERANCE);
      return result.wires;
    });
    oh['tiles'].set(t.key, output);
    return { input, output };
  }
  return {
    add, remove(t: LoadedTile) { loaded.delete(t); onTileUnloaded.forEach(f => f(t)); },
    snapshot(x: number, z: number) {
      oh.update(new Vector3(x, 12, z));
      return [...new Set([...oh['nearby'].values()].flat())];
    },
  };
}

// Nezávislá mez i mezi vzorky, včetně nájezdů. Rozdělit na polynomiální
// intervaly podle všech hran buněk, zlomů sklonu, obrysu a prolnutí #600.
function peak({ a, b }: Wire) {
  const cuts = new Set([0, 1]);
  function crossing(u: number, v: number, levels: readonly number[]) {
    for (const h of levels) {
      const t = (h - u) / (v - u);
      if (t > 0 && t < 1) cuts.add(t);
    }
  }
  for (const [j, start] of [[0, dmr.x0], [2, dmr.z0]]) {
    const cell = Math.floor((Math.min(a[j], b[j]) - start) / dmr.cell);
    for (let k = cell + 1; start + k * dmr.cell < Math.max(a[j], b[j]); k++) {
      crossing(a[j], b[j], [start + k * dmr.cell]);
    }
  }
  const station = (p: Wire['a']) => stefanikAxis.station(p[0], p[2]);
  const lateral = (p: Wire['a']) => stefanikAxis.lateral(p[0], p[2]);
  const s = station(a), t = station(b), u = lateral(a), v = lateral(b);
  const eps = 1e-8;
  crossing(s, t, [...plan.knots.map(k => k[0]), plan.south - eps, plan.southFull, plan.widen, plan.wide - eps, plan.wide]);
  crossing(s - plan.skew * u, t - plan.skew * v, [plan.bank - eps, plan.northFull, plan.north, plan.north + eps]);
  const width = (x: number) => plan.halfWidth +
    (plan.headWidth - plan.halfWidth) * (x - plan.widen) / (plan.wide - plan.widen);
  for (const sign of [-1, 1]) {
    crossing(sign * u, sign * v, [0, plan.sideFull, plan.side, plan.side + eps, plan.halfWidth + eps, plan.headWidth + eps]);
    crossing(sign * u - width(s), sign * v - width(t), [eps]);
  }

  const sorted = [...cuts].sort((a, b) => a - b);
  const steps = 1024;
  let max = 0;
  const protectedWire = profile(a) !== null || profile(b) !== null;
  for (let i = 1; i < sorted.length; i++) {
    const mid = (sorted[i - 1] + sorted[i]) / 2;
    const inside = deckAt(a[0] + (b[0] - a[0]) * mid, a[2] + (b[2] - a[2]) * mid) !== null;
    for (let j = 0; j <= steps; j++) {
      const f = sorted[i - 1] + (sorted[i] - sorted[i - 1]) * j / steps;
      const at = (k: number) => a[k] + (b[k] - a[k]) * f;
      const deck = deckAt(at(0), at(2));
      if (!protectedWire && deck !== null) throw Error('Vnitřek úsečky na profilu');
      // Na rozhraní nesmí být skok: obě jednostranné hodnoty musejí být DMR.
      if ((deck !== null) !== inside) {
        const station = s + (t - s) * f, side = u + (v - u) * f;
        if (station > plan.south + eps && station - plan.skew * side < plan.north - eps
          && Math.abs(side) < plan.side - eps) throw Error('Nespojitý profil');
      }
      const gap = Math.abs(at(1) - CONTACT_HEIGHT - (deck ?? terrain.heightAt(at(0), at(2))));
      max = Math.max(max, gap);
    }
  }
  // Stupeň ≤ 11: bilineární DMR × nejvýše tři kubické přechody.
  // Dvakrát Markovova nerovnost a zbytek lineární interpolace (viz protokol).
  return max / (1 - 11 ** 2 * 10 ** 2 / (2 * steps ** 2));
}

describe('Štefánikův most – všechny kontaktní dráty ve třech dlaždicích', () => {
  preparedTest('ověří i vnitřky úseček, bez změny vrcholů na desce a při vstupu do profilu', 3, function* () {
    const f = fixture();
    yield;
    for (const [i, tile] of tiles.entries()) {
      if (i > 0) yield;
      const { input, output } = f.add(tile);
      expect(output.length).toBeLessThanOrEqual(1.25 * input.length);
      expect(Math.max(...output.map(peak))).toBeLessThan(0.1);
      const rounded = (p: Wire['a']): Wire['a'] => [Math.fround(p[0]), Math.fround(p[1]), Math.fround(p[2])];
      const gpu = output.map(({ a, b }) => peak({ a: rounded(a), b: rounded(b) }));
      expect(Math.max(...gpu)).toBeLessThan(0.1);
      for (const wire of input) {
        if (profile(wire.a) !== null || profile(wire.b) !== null) {
          expect(output).toContain(wire);
          continue;
        }
        const { before, after, wires } = subdivideTerrainWire(dmr, wire)!;
        expect(wires.length).toBeLessThanOrEqual(3);
        expect(after).toBeLessThanOrEqual(0.09);
        expect(before).toBeLessThanOrEqual(peak(wire) + 1e-10);
        if (before <= WIRE_TOLERANCE) expect(output).toContain(wire);
      }
    }
  });

  it('reprodukuje všech pět míst #635 a hlídá celou původní úsečku i po rozdělení', () => {
    const f = fixture();
    const lines = tiles.flatMap(t => f.add(t).input);
    for (const [x, z, gap, oldPeak, newPeak] of [
      [259.952349, -864.700012, -0.124778, 0.125811, 0],
      [520.034026, -917.832046, 0.211467, 0.213920, 0],
      [519.721914, -921.177899, 0.153186, 0.158374, 0.030360],
      [479.843972, -912.090678, 0.133570, 0.138487, 0.001167],
      [260.228050, -867.944297, -0.133052, 0.139631, 0.000198],
    ]) {
      const hit = lines.filter(({ a, b }) => {
        const t = (x - a[0]) / (b[0] - a[0]);
        return t > 0 && t < 1 && Math.abs(a[2] + (b[2] - a[2]) * t - z) < 1e-6;
      });
      expect(hit).toHaveLength(1);
      const { a, b } = hit[0];
      const y = a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
      expect(y - CONTACT_HEIGHT - terrain.heightAt(x, z)).toBeCloseTo(gap, 5);
      const result = subdivideTerrainWire(dmr, hit[0])!;
      expect(result.before).toBeCloseTo(oldPeak, 5);
      expect(result.after).toBeCloseTo(newPeak, 5);
      expect(result.wires).toHaveLength(2);
    }
  });

  it('v obou švech odebere a obnoví skutečné členy buněk, ne jen stejné souřadnice', () => {
    const [center, east, south] = tiles;
    for (const [other, id] of [[east, 416050996], [south, 905525699]] as const) {
      const f = fixture(), local = f.add(center).output, remote = f.add(other).output;
      const rail = center.data.rails.find(r => r.id === id)!;
      const [x, z] = other === east ? rail.p.slice(-2) : rail.p;
      const tip = (p: Wire['a']) => p[0] === x && p[2] === z;
      const endpoint = (lines: Wire[]) => lines.flatMap(w => [w.a, w.b]).find(tip);
      const before = f.snapshot(x, z);
      expect(endpoint(local)).toEqual([x, terrain.heightAt(x, z) + CONTACT_HEIGHT, z]);
      expect(endpoint(remote)).toEqual(endpoint(local));
      f.remove(other);
      const reduced = f.snapshot(x, z);
      expect(reduced).toEqual(before.filter(w => local.includes(w)));
      expect(reduced.length).toBeLessThan(before.length);
      f.remove(center);
      expect(f.snapshot(x, z)).toEqual([]);
      f.add(center);
      f.add(other);
      const restored = f.snapshot(x, z);
      expect(restored).toEqual(before);
      expect(restored.some(w => before.includes(w))).toBe(false);
    }
  });
});
