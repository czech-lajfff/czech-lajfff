import { readFileSync } from 'node:fs';
import { Vector3, type InstancedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { TramOverhead } from '../../src/transit/tramOverhead';
import mounts from '../../src/transit/tramSupports.json';
import { CONTACT_HEIGHT } from '../../src/transit/tramWireHeight';
import { sampleHeight } from '../../src/world/heightfield';
import { stefanikApproaches } from '../../src/world/stefanikApproaches';
import { stefanikProfile } from '../../src/world/stefanikProfile';
import type { LoadedTile } from '../../src/world/WorldStream';

const grid = decodeTerrain(readFileSync('public/data/terrain.bin'));
const terrain = { waterLevelAsl: grid.waterLevelAsl, heightAt: (x: number, z: number) => sampleHeight(grid, x, z) };
const { deckAt } = stefanikProfile(terrain);
const upper = stefanikApproaches({ stefanikDeckAt: deckAt })!;
function load(tx: number, tz: number) {
  const data = decodeTile(readFileSync(`public/data/world/t_${tx}_${tz}.bin`));
  return { key: tx + ',' + tz, tx, tz, data } as LoadedTile;
}
const tile = load(0, -2), east = load(1, -2), south = load(0, -1);
const { rails, roads } = tile.data;
const m = mounts['0,-2'];
const lower = [141493831, 106516483];

function fixture(selection?: typeof upper, initial = tile) {
  const loaded = new Set([initial]);
  const onTileLoaded: ((t: LoadedTile) => void)[] = [], onTileUnloaded: typeof onTileLoaded = [];
  const ctx = {
    terrain,
    collision: { groundAt: () => ({ y: 6 }) },
    world: {
      onTileLoaded, onTileUnloaded, tilesNear: () => loaded,
      forEachTile: (f: (t: LoadedTile) => void) => loaded.forEach(f),
    },
  } as unknown as GameCtx;
  const oh = new TramOverhead(ctx, selection);
  return {
    add(t: LoadedTile) { loaded.add(t); onTileLoaded.forEach(f => f(t)); },
    remove(t: LoadedTile) { loaded.delete(t); onTileUnloaded.forEach(f => f(t)); },
    snapshot(x = 390, z = -870) {
      oh.update(new Vector3(x, 12, z));
      const { attributes, drawRange } = oh.wire.geometry;
      const mesh = oh.group.getObjectByName('tram-wire-supports') as InstancedMesh;
      return {
        wires: attributes.position.array.slice(0, drawRange.count * 3),
        poles: mesh.instanceMatrix.array.slice(0, mesh.count * 16),
      };
    },
  };
}

describe('Štefánikův most – výběr horní úrovně', () => {
  it('ověřuje obě reprezentace mostních kolejí a celou oblast po 25 cm včetně větví bez bridge', () => {
    const { bridgeRails } = decodeBase(readFileSync('public/data/world/base.bin'));
    const ids = [416051000, 416051005, 475364624, 475364625, 475364626, 475364627];
    expect(bridgeRails.filter(r => upper.rail(r)).map(r => r.id).sort()).toEqual(ids);
    expect(rails.filter(r => r.bridge && upper.rail(r)).map(r => r.id).sort()).toEqual(ids);
    expect(rails.filter(r => !r.bridge && upper.rail(r)).map(r => r.id)).toEqual([
      22897819, 22897820, 30079447, 32548470, 416050984, 416050990, 416050996, 416051011, 416051016,
      905486575, 905486593, 905525699, 1377439266, 1377439268,
    ]);
    for (const r of rails) {
      const curve = new Polyline(Array.from(r.p)), height = upper.rail(r);
      let samples = 0, peak = 0, previous;
      for (let s = 0; s <= curve.length; s += 0.25) {
        const [x, z, h] = curve.sample(s);
        const y = height?.(x, z) ?? null;
        if (deckAt(x, z) !== y) throw Error('Chybné patro ' + r.id);
        if (y !== null) {
          samples++;
          for (const u of [-0.75, 0.75]) {
            const a = x + u * Math.cos(h), b = z - u * Math.sin(h);
            if (height?.(a, b) !== deckAt(a, b)) throw Error('Chybná kolejnice ' + r.id);
          }
        }
        const actual = y ?? terrain.heightAt(x, z);
        if (previous !== undefined) peak = Math.max(peak, Math.abs(actual - previous));
        previous = actual;
      }
      expect(samples > 0, String(r.id)).toBe(!!height);
      if (height) expect(peak, String(r.id)).toBeLessThan(0.05);
    }
  });

  it('drát i uvnitř desetimetrových úseček drží odstup od zvolené koleje', () => {
    // Samostatná dávka bez převěsů, pouze kontaktní dráty.
    const selected = rails.filter(r => upper.rail(r));
    const f = fixture(upper, { ...tile, key: 'bez podpěr', data: { ...tile.data, rails: selected } });
    let worst = 0, count = 0;
    for (const [cx, cz] of [[420, -610], [405, -750], [390, -870]]) {
      const { wires } = f.snapshot(cx, cz);
      for (let i = 0; i < wires.length; i += 6) {
        const sample = (j: number, t: number) => wires[i + j] * (1 - t) + wires[i + j + 3] * t;
        for (let j = 0; j <= 10; j++) {
          const x = sample(0, j / 10), z = sample(2, j / 10);
          const y = deckAt(x, z);
          if (y === null) continue;
          count++;
          worst = Math.max(worst, Math.abs(sample(1, j / 10) - CONTACT_HEIGHT - y));
        }
      }
    }
    expect(count).toBeGreaterThan(1500);
    expect(worst).toBeLessThan(0.1);
  });

  it('nepřenáší ID přes šev, sdílený uzel leží na DMR; po výměně dlaždice obnoví stejné vedení', () => {
    for (const [other, id, first] of [[east, 416050996, true], [south, 905525699, false]] as const) {
      const a = rails.find(r => r.id === id)!, b = other.data.rails.find(r => r.id === id)!;
      const [x, z] = first ? a.p.slice(-2) : a.p;
      expect([x, z]).toEqual(Array.from(first ? b.p.slice(0, 2) : b.p.slice(-2)));
      expect(upper.rail(a)!(x, z)).toBeNull();
      expect(upper.rail(b)).toBeUndefined();
      const f = fixture(upper);
      f.add(other);
      const both = f.snapshot(x, z);
      f.remove(tile);
      expect(f.snapshot(x, z)).toEqual(fixture(undefined, other).snapshot(x, z));
      f.add(tile);
      f.remove(other);
      f.add(other);
      expect(f.snapshot(x, z)).toEqual(both);
    }
  });

  it('odmítá změnu tvaru, příznaků i cizí kolej přímo pod mostem', () => {
    const r = rails.find(r => r.id === 416050984)!;
    const p = r.p.slice();
    p[6] += 0.1;
    for (const changes of [{ p }, { bridge: 1 as const }, { tunnel: 1 as const }, { t: 'rail' }, { id: 0 }])
      expect(upper.rail({ ...r, ...changes })).toBeUndefined();
    expect(upper.rail(r)!(406, -750)).toBeNull();
    for (const id of lower) {
      const road = roads.find(r => r.id === id)!;
      expect(upper.rail(road)).toBeUndefined();
      // Ve hře jde o silnice. Záporná kontrola i s hypotetickou tramvají dole.
      const rail = { ...road, t: 'tram', tunnel: undefined };
      const path = new Polyline(Array.from(road.p));
      const [x, z] = path.sample(path.length / 2);
      expect(deckAt(x, z)! - terrain.heightAt(x, z)).toBeGreaterThan(5);
      const test = { ...tile, data: { ...tile.data, rails: [rail] } };
      expect(fixture(upper, test).snapshot(x, z)).toEqual(fixture(undefined, test).snapshot(x, z));
    }
  });

  it('bez nové desky se nezmění ani drát, ani převěs, ani paty sloupů', () => {
    expect(stefanikApproaches(null)).toBeUndefined();
    const missing = stefanikApproaches({ stefanikDeckAt: () => null });
    for (const [x, z] of [[390, -870], [420, -610]]) {
      const current = fixture().snapshot(x, z);
      expect(fixture(missing).snapshot(x, z)).toEqual(current);
      expect(fixture(stefanikApproaches(null)).snapshot(x, z)).toEqual(current);
    }
    expect(fixture(upper).snapshot()).not.toEqual(fixture().snapshot());
  });

  it('přijímá jen ověřené dvojice závěsů, změněnou patu ani nejednoznačnou trať nepřijme', () => {
    const rows = [];
    for (let i = 0; i < m.length; i += 9) if (upper.support(tile, m, i)) rows.push(i / 9);
    expect(rows).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28]);
    const i = 13 * 9;
    const mount = upper.support(tile, m, i)!;
    expect(mount(406, -750)).toBeNull(); // uvnitř desky, ale nepatří tomuto převěsu
    const changed = m.slice();
    changed[i + 4]++;
    expect(upper.support(tile, changed, i)).toBeUndefined();
    expect(upper.support(east, m, i)).toBeUndefined();
    const extra = { ...rails.find(r => r.id === 416050984)!, id: 0 };
    expect(upper.support({ ...tile, data: { rails: [...rails, extra] } }, m, i)).toBeUndefined();
  });

  it('čte výšku každé paty ve vlastním XY, za hranou desky zůstává DMR', () => {
    const { poles } = fixture(upper).snapshot(402, -750);
    let on = 0, off = 0;
    for (let i = 0; i < m.length; i += 9) {
      if (!upper.support(tile, m, i)) continue;
      for (const k of (m[i + 8] & 4 ? [4] : [4, 6])) {
        const x = m[i + k] / 10, z = m[i + k + 1] / 10 - 1000;
        const y = deckAt(x, z);
        if (y === null) off++; else on++;
        // Dolní konec svislého dříku z matice instance (lokální y = −0,5).
        let foot;
        for (let j = 0; j < poles.length; j += 16) {
          if (Math.hypot(poles[j + 12] - x, poles[j + 14] - z) < 0.001 && poles[j + 4] === 0 && poles[j + 6] === 0)
            foot = poles[j + 13] - poles[j + 5] / 2;
        }
        expect(foot, 'Řádek ' + i / 9).toBeCloseTo(y ?? terrain.heightAt(x, z), 4);
      }
    }
    expect([on, off]).toEqual([21, 7]);
  });
});
