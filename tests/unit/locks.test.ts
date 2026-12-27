import { preparedTest } from '../lib/preparedTest';
import { readFileSync } from 'node:fs';
import { Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { lockCycle, lockSeconds, scheduledLock } from '../../src/world/lockCycle';
import { inLock, lockSites, midpoint, partitionLock } from '../../src/world/lockSites';
import { RiverMask, type RiverData } from '../../src/world/river';
import { decodeBase } from '../../src/data/worldCodec.mjs';
import { createWater } from '../../src/world/Environment';
import { GameTime } from '../../src/core/GameTime';
import { readRiver } from '../../tools/lib/river-files.mjs';

const june = { y: 2026, m: 6, d: 15, wd: 1 };
const h = (hours: number, min = 0) => hours * 3600 + min * 60;

describe('komorování', () => {
  it.each([true, false])('mění hladinu jen se zavřenými vraty (proti proudu %s)', (upstream) => {
    const entry = lockCycle('smichov', 90, upstream), middle = lockCycle('smichov', upstream ? 660 : 480, upstream), exit = lockCycle('smichov', lockSeconds('smichov', upstream) - 30, upstream);
    expect(entry[upstream ? 'lower' : 'upper']).toBe(1);
    expect(exit[upstream ? 'upper' : 'lower']).toBe(1);
    expect(middle).toEqual({ level: 0.5, upper: 0, lower: 0, progress: 0.5, upstream });
    let last = entry.level;
    for (let t = 90; t <= lockSeconds('smichov', upstream); t++) {
      const v = lockCycle('smichov', t, upstream);
      expect(v.level).toBeGreaterThanOrEqual(0);
      expect(v.level).toBeLessThanOrEqual(1);
      expect(v.upper * v.lower).toBe(0);
      if (last !== v.level) {
        expect(v.lower + v.upper).toBe(0);
        expect(v.progress).toBe(0.5);
      }
      last = v.level;
    }
  });

  it('používá pražský letní čas bez zrychlení a po skoku okamžitě vrátí správný stav', () => {
    let now = Date.parse('2026-06-15T07:11:00Z');
    const time = new GameTime(undefined, () => now);
    expect(time.live).toBe(true);
    expect(scheduledLock('smichov', time.today, time.seconds).level).toBe(0.5);
    now += 60_000; time.update(0.016);
    expect(scheduledLock('smichov', time.today, time.seconds).level).toBeCloseTo(9 / 16);
    now += 45 * 60_000; time.update(0.016);
    expect(scheduledLock('smichov', time.today, time.seconds).level).toBeCloseTo(0.1);
  });

  it('neproplouvá v noci a rozlišuje sezónu lodí od celoroční dostupnosti komor', () => {
    expect(scheduledLock('smichov', { ...june, m: 4 }, h(9)).progress).toBe(0);
    expect(scheduledLock('smichov', { ...june, m: 10 }, h(20, 30)).progress).not.toBeNull();
    for (const m of [1, 3, 11, 12]) expect(scheduledLock('smichov', { ...june, m }, h(9, 15)).progress).toBeNull();
    expect(scheduledLock('smichov', june, h(22, 30)).progress).toBeNull();
    expect(scheduledLock('stvanice-mala', { ...june, m: 1 }, h(7, 8)).level).toBe(0.5);
    expect(scheduledLock('stvanice-velka', june, h(17)).progress).toBeNull();
  });

  it('na Mánesu modeluje pouze objednané termíny v pracovní dny', () => {
    expect(scheduledLock('manes', june, h(10, 6)).level).toBe(0.5);
    for (const day of [{ ...june, wd: 6 }, { y: 2026, m: 7, d: 6, wd: 1 }, { y: 2026, m: 4, d: 6, wd: 1 }]) {
      expect(scheduledLock('manes', day, h(10, 9)).progress).toBeNull();
    }
    expect(scheduledLock('manes', june, h(15)).progress).toBeNull();
  });
});

describe('půdorysy komor', () => {
  const box = { minX: 0, minZ: 0, maxX: 4, maxZ: 4 };
  const names = ['modrany', 'sitkov', 'staromestsky', 'stvanice'];
  const river: RiverData = { bbox: box, datum: 15, cell: 4, cuts: [],
    pools: names.map((id, i) => ({ id, name: id, level: 3 - i, asl: 18 - i, dem: null, seeds: [] })) };
  const sites = lockSites(new RiverMask([], river, box));
  const area = (p: number[]) => Math.abs(p.reduce((a, x, i) => i % 2 ? a
    : a + x * p[(i + 3) % p.length] - p[i + 1] * p[(i + 2) % p.length], 0)) / 2;

  it('rozřízne vodu bez mezer a překryvů; všechny komory mají vlastní výšky ze zdrží', () => {
    expect(sites.map((s) => [s.high, s.low])).toEqual([[3, 1], [3, 2], [1, 0], [1, 0]]);
    for (const s of sites) {
      const [x0, z0, x1, z1] = s.box, big = [x0 - 20, z0 - 20, x1 + 20, z0 - 20, x1 + 20, z1 + 20, x0 - 20, z1 + 20];
      const { inside, outside } = partitionLock(big, s);
      expect(area(inside)).toBeCloseTo(area(s.outline.flat()));
      expect(area(inside) + outside.reduce((a, p) => a + area(p), 0)).toBeCloseTo(area(big));
      const [ux, uz] = midpoint(s.upper), [lx, lz] = midpoint(s.lower);
      expect(inLock(s, (ux + lx) / 2, (uz + lz) / 2)).toBe(true);
      expect(inLock(s, 2 * ux - lx, 2 * uz - lz)).toBe(false);
    }
  });

  it('se starými daty bez zdrží nezavádí náhradní hladinu', () => {
    expect(lockSites(new RiverMask([], null, box))).toEqual([]);
  });
});

preparedTest('na skutečné mapě navazuje hladina masky i meshe na obou stranách všech otevřených vrat', 2, function* () {
  const data: RiverData = readRiver();
  const { water } = decodeBase(readFileSync('public/data/world/base.bin'));
  const mask = new RiverMask(water, data, data.bbox);
  const sites = lockSites(mask);
  const { mesh, lockWater } = createWater(water, undefined, mask, undefined, sites);
  yield;
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  expect(sites).toHaveLength(4);
  for (const [i, site] of sites.entries()) {
    if (i === 2) yield;
    for (const end of ['upper', 'lower'] as const) {
      const elapsed = end === 'lower' ? 90 : lockSeconds(site.kind, true) - 30;
      const state = lockCycle(site.kind, elapsed, true);
      expect(state[end]).toBe(1);
      const level = end === 'upper' ? site.high : site.low;
      const gate = site[end], [x, z] = midpoint(gate);
      const dx = gate[1][0] - gate[0][0], dz = gate[1][1] - gate[0][1], len = Math.hypot(dx, dz);
      const point = (d: number, off = 0): [number, number] => [x + (off * dx - d * dz) / len, z + (off * dz + d * dx) / len];
      const outward = end === 'upper' ? 0.25 : -0.25;
      const half = (site.low + site.high) / 2;
      lockWater.setLevel(i, half);
      expect(mask.levelAt(...point(-outward))).toBeCloseTo(half, 4);
      expect(mask.levelAt(...point(outward))).toBeCloseTo(level, 4);
      lockWater.setLevel(i, site.low + (site.high - site.low) * state.level);
      // Více stop v šířce vrat, krok 25 cm včetně původního schodu na Mánesu.
      for (const off of [-2, 0, 2]) for (let d = -6; d <= 6; d += 0.25) {
        if (d === 0) continue;
        const [px, pz] = point(d, off);
        const at = `${site.kind}/${end}, d=${d}, off=${off}`;
        expect(mask.isWater(px, pz), at).toBe(true);
        expect(mask.levelAt(px, pz), at).toBeCloseTo(level, 4);
        ray.ray.origin.set(px, 20, pz);
        expect(ray.intersectObject(mesh)[0]?.point.y, at).toBeCloseTo(level, 4);
      }
    }
  }
});
