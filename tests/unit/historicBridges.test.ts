import { preparedTest } from '../lib/preparedTest';
import { Raycaster, Vector3 } from 'three';
import { readFileSync } from 'node:fs';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { MANES, MANES_FRAME, manesSpans } from '../../src/world/manesBridgeLayout';
import { HLAVKUV } from '../../src/world/hlavkuvProfile';
import { RiverMask, type RiverData } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { describe, expect, it } from 'vitest';
import { toLocal } from '../../src/geo/proj';
import { deckFrame } from '../../src/world/bridgeEdges';
import { Polyline } from '../../src/core/util';
import { CRUISE_CLEARANCE, hasHistoricBridgeLamps, HISTORIC_DECKS, historicLayout } from '../../src/world/historicBridgeLayout';
import { readRiver } from '../../tools/lib/river-files.mjs';

describe('Čechův most a most Legií', () => {
  for (const [i, spec] of HISTORIC_DECKS.entries()) {
    const f = deckFrame(...toLocal(spec.a[0], spec.a[1]), ...toLocal(spec.b[0], spec.b[1]));
    const plan = historicLayout(spec);
    it(`${spec.name}: čtyři nároží a souvislá řada polí bez překryvu`, () => {
      expect(plan.towers).toHaveLength(4);
      for (const s of [false, true]) {
        const end = plan.towers.filter(t => (t.station > f.length / 2) === s);
        expect(end).toHaveLength(2);
        expect(f.offset(end[0].x, end[0].z) * f.offset(end[1].x, end[1].z)).toBeLessThan(0);
        expect(end.every(t => Math.abs(t.station - (s ? f.length : 0)) < 34)).toBe(true);
      }
      // Domky u divadla stojí na krajním říčním pilíři, ne až na nábřeží.
      if (i === 1) for (const t of plan.towers.slice(2)) expect(Math.abs(t.station - plan.piers[7])).toBeLessThan(1);
      const stations = [0, ...plan.piers, f.length];
      expect(stations).toHaveLength(i === 0 ? 4 : 10);
      stations.slice(1).forEach((s, j) => expect(s - stations[j]).toBeGreaterThan(15));
    });
    it(`${spec.name}: lampy vzniknou jednou na okrajích, nikoli v jízdním pruhu`, () => {
      expect(plan.lamps).toHaveLength(i === 0 ? 12 : 16);
      for (const [k, l] of plan.lamps.entries()) {
        expect(l.station).toBeGreaterThan(0);
        expect(l.station).toBeLessThan(f.length);
        const off = Math.abs(f.offset(l.x, l.z));
        expect(off).toBeGreaterThan(6.69);
        expect(off).toBeLessThan(spec.hw);
        if (i === 1) expect(off).toBeCloseTo(spec.hw - 0.25);
        expect(plan.lamps.slice(k + 1).every(p => Math.hypot(p.x - l.x, p.z - l.z) > 3)).toBe(true);
      }
    });
  }

  it('podstavce a hydry jsou na protilehlých zhlavích obou pilířů', () => {
    const spec = HISTORIC_DECKS[0];
    const f = deckFrame(...toLocal(...spec.a), ...toLocal(...spec.b));
    const { heads } = historicLayout(spec);
    expect(heads).toHaveLength(2);
    for (const { station, guardian, hydra } of heads) {
      expect(f.offset(guardian.x, guardian.z)).toBeGreaterThan(10);
      expect(f.offset(hydra.x, hydra.z)).toBeLessThan(-10);
      expect(Math.abs(guardian.station - station)).toBeLessThan(2);
      expect(Math.abs(hydra.station - station)).toBeLessThan(2);
    }
    expect(hasHistoricBridgeLamps(311105555)).toBe(true);
    expect(hasHistoricBridgeLamps(106518154)).toBe(true);
    expect(hasHistoricBridgeLamps(141493836)).toBe(false); // připojený chodník u nábřeží
  });
});

preparedTest('na společné mapě zachová obě ramena Hlávkova mostu i bez doplňku IPR', 5, function* () {
  const base = decodeBase(readFileSync('public/data/world/base.bin'));
  const heights = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const river: RiverData = readRiver();
  const terrain = new Terrain(heights, base.bbox, new RiverMask(base.water, river, base.bbox), 1);
  yield;
  const names = new Set<string>([HLAVKUV, MANES, ...HISTORIC_DECKS.map(d => d.name)]);
  const bridges = new Bridges({
    ...base,
    bridges: base.bridges.filter(b => b.name && names.has(b.name)),
    bridgeRails: [],
  }, terrain);
  expect(bridges.historicLamps).toHaveLength(28);
  // celý Čechův most je osvětlený: v každém poli dvě dvojice a každá lampa stojí na mostovce
  const plan = historicLayout(HISTORIC_DECKS[0]), ends = [0, ...plan.piers, 171];
  for (let k = 0; k < 3; k++) expect(plan.lamps.filter(l => l.station > ends[k] && l.station < ends[k + 1])).toHaveLength(4);
  for (const l of bridges.historicLamps) expect(Math.abs(bridges.deckAt(l.x, l.z)! - l.y)).toBeLessThan(1.5);
  expect(bridges.manesLamps).toHaveLength(10);
  yield;
  const collision = new Collision(terrain, bridges);
  const f = MANES_FRAME;
  const height = (s: number) => {
    const { x, z } = f.at(s);
    const y = bridges.deckAt(x, z);
    expect(y).not.toBeNull();
    return y!;
  };
  // Na obou čelech každé klenby projede člun, vyšší profil narazí.
  for (const { a, b } of manesSpans(height)) {
    const s = (a + b) / 2;
    const center = f.at(s);
    const water = terrain.waterLevelAt(center.x, center.z);
    for (const side of [-f.hw, f.hw]) {
      const { x, z } = f.at(s, side);
      expect(collision.hitsBridgeNavigation(x, z, 1.8, water, 3.4)).toBe(false);
      expect(collision.hitsBridgeNavigation(x, z, 1.8, water, 8)).toBe(true);
    }
  }
  // Body na osách ve zlomech zaměřeného profilu. Výška je v metrech Bpv.
  for (const [x, z, asl] of [[1134, -725, 192.1], [1124 + 7 * 109 / 208, -1010, 192.75]]) {
    expect(bridges.deckAt(x, z)).toBeCloseTo(asl - heights.waterLevelAsl, 3);
  }
  yield;
  for (const spec of HISTORIC_DECKS) {
    const [ax, az] = toLocal(spec.a[0], spec.a[1]), [bx, bz] = toLocal(spec.b[0], spec.b[1]);
    const level = terrain.waterLevelAt(ax + (bx - ax) / 4, az + (bz - az) / 4);
    const deck = bridges.deckAt((ax + bx) / 2, (az + bz) / 2);
    expect(deck).toBeGreaterThan(level + 8);
    expect(deck).toBeLessThan(level + 9.5);
  }

  // Mostem Legií propluje v šesti polích přívoz i parník, ostrov a krajní pole jsou zavřené (jako historic-bridges.mjs).
  {
    const spec = HISTORIC_DECKS[1], [ax, az] = toLocal(...spec.a), f2 = deckFrame(ax, az, ...toLocal(...spec.b));
    const stations = [0, ...historicLayout(spec).piers, f2.length];
    const { beam, height, margin } = CRUISE_CLEARANCE;
    stations.slice(1).forEach((end, i) => {
      const s = (stations[i] + end) / 2, open = ![4, 5, 9].includes(i + 1);
      const p = (o: number): [number, number] => [ax + s * f2.ux + o * f2.uz, az + s * f2.uz - o * f2.ux];
      for (const side of [16, -16]) {
        const path = new Polyline([...p(side), ...p(-side)]);
        expect(collision.boatRouteClear(path, 4.5, 3.3), `pole ${i + 1}, přívoz`).toBe(open);
        expect(collision.boatRouteClear(path, beam / 2, height + margin), `pole ${i + 1}, parník`).toBe(open);
      }
    });
  }

  yield;
  // Žádný pilíř ani opěra nevyčnívá nad vozovku a chodníky, ani na klesajících koncích mostu Legií.
  {
    const spec = HISTORIC_DECKS[1], plan2 = historicLayout(spec), [ax, az] = toLocal(...spec.a), f2 = deckFrame(ax, az, ...toLocal(...spec.b));
    const mesh = bridges.group.getObjectByName('bridges')!, ray = new Raycaster();
    let end = false;
    for (let s = -2.9; s < f2.length + 2.5; s += s < 10 || s > f2.length - 40 ? 0.2 : 5) for (const o of [-7, -5.5, -3, 0, 3, 5.5, 7]) {
      if (!end && s > f2.length - 40) { end = true; yield; }
      const x = ax + s * f2.ux + o * f2.uz, z = az + s * f2.uz - o * f2.ux, deck = bridges.deckAt(x, z);
      if (deck === null) continue;
      if (plan2.towers.some(t => Math.hypot(t.x - x, t.z - z) < 2.6)) continue;
      const from = new Vector3(x, deck + 2.5, z);
      bridges.updateVisibility(from);
      ray.set(from, new Vector3(0, -1, 0));
      const hit = ray.intersectObject(mesh, false)[0];
      expect(hit, `${s} / ${o}`).toBeDefined();
      expect(hit.point.y - deck, `${s} / ${o}`).toBeLessThan(Math.abs(o) > 5 ? 0.03 : 0.1);
    }
  }

  // Krajní náhradní pilíř stojí jižně od podchodu. Jeho pata je pod dnem, vrchol dosedá k podhledu.
  const [px, pz] = toLocal(50.0974343, 14.4371018);
  const axis = deckFrame(1124, -901, 1131, -1109);
  const bed = terrain.heightAt(px, pz);
  const deck = bridges.deckAt(px, pz)!;
  const support = bridges.walls.filter(wall =>
    Math.hypot((wall.ax + wall.bx) / 2 - px, (wall.az + wall.bz) / 2 - pz) < 2 &&
    Math.hypot(wall.ax - wall.bx, wall.az - wall.bz) > 30);
  expect(support).toHaveLength(2);
  for (const wall of support) {
    expect(wall.base).toBeCloseTo(bed - 1, 2);
    expect(wall.top).toBeGreaterThan(5);
    expect(wall.top).toBeCloseTo(deck - 1.3, 2);
  }
  const mesh = bridges.group.getObjectByName('bridges')!;
  const from = new Vector3(px + axis.ux * 3, 0, pz + axis.uz * 3);
  const ray = new Raycaster(from, new Vector3(-axis.ux, 0, -axis.uz), 0, 3);
  for (const y of [bed + 0.2, deck - 1.5]) {
    ray.ray.origin.y = y;
    bridges.updateVisibility(ray.ray.origin);
    const hit = ray.intersectObject(mesh, false)[0];
    expect(hit?.distance).toBeCloseTo(1.35, 1);
  }

  // Původní bod podchodu na břehu zůstává průchozí.
  const [x, z] = toLocal(50.0976, 14.4370);
  const ground = terrain.heightAt(x, z);
  expect(collision.resolve(x, z, 0.35, ground).hit).toBe(false);
});
