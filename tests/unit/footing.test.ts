// Nohy postav stojí na nakresleném povrchu, výška pro auta a kola se nemění (#1408).
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { Group, Scene } from 'three';
import type { GameCtx } from '../../src/core/ctx';
import { Player } from '../../src/player/Player';
import { Skateboard } from '../../src/player/Skateboard';
import { KIND } from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Collision } from '../../src/world/Collision';
import { FootingMap, footingOf, packFooting } from '../../src/world/footing';
import { sampleHeight } from '../../src/world/heightfield';
import { blendedHeight } from '../../src/world/regionHeight';
import { raisedOf } from '../../src/world/raisedRoads';
import { indexedRoofHeight } from '../../src/world/roofIndex';
import { readRoads } from '../../tools/lib/road-files.mjs';

const N = 2000;
/** dlaždice 0,0 s chodníkem 17 cm nad zemí pro x ≥ 10 */
const curb = () => { const cells = new Uint8Array(N * N); for (let j = 0; j < N; j++) cells.fill(17, j * N + 40, (j + 1) * N); return packFooting(0, 0, cells); };
const collision = (heightAt: (x: number, z: number) => number, deckAt: () => number | null = () => null) => new Collision(
  { bbox: { minX: -2000, minZ: -2000, maxX: 2000, maxZ: 2000 }, heightAt, water: { pool: () => 0, levels: [0] } } as never, { walls: [], deckAt } as never);

/** okolí Prahy o 50 m výš: uvnitř města se do výšky nesmí promítnout */
const FAR = { x0: -50000, z0: -50000, cell: 100000, nx: 2, nz: 2, heights: Float32Array.of(50, 50, 50, 50), waterLevelAsl: 0 };

describe('odstup nakresleného povrchu', () => {
  it('přes obrubník přechází plynule a po odebrání dlaždice zmizí', () => {
    const map = new FootingMap();
    map.set('0,0', curb());
    expect(map.at(9, 50)).toBe(0);
    expect(map.at(11, 50)).toBeCloseTo(0.17);
    expect(map.at(10, 50)).toBeCloseTo(0.085);
    for (let x = 9.5; x < 10.5; x += 0.02) expect(map.at(x + 0.02, 50) - map.at(x, 50)).toBeLessThan(0.015);
    expect(map.at(499.99, 50)).toBeGreaterThan(0.08); // sousední dlaždice chybí
    map.remove('0,0');
    expect(map.at(11, 50)).toBe(0);
  });

  it('zvedne jen nohy postav, `groundAt` a mosty ne', () => {
    const c = collision(() => 3), bridge = collision(() => 3, () => 8);
    for (const x of [c, bridge]) x.setFooting('0,0', curb());
    expect(c.groundAt(12, 50).y).toBe(3);
    expect(c.feetAt(12, 50)).toBeCloseTo(3.17);
    expect(c.feetAt(5, 50)).toBe(3);
    expect(bridge.feetAt(12, 50)).toBe(8);
    expect(c.footLift(12, 50, 6)).toBe(0); // střecha nebo schody nad chodníkem
  });

  it('hráč na obrubník vystoupá bez skoku a jeho poloha pro hru zůstane na zemi', () => {
    const c = collision(() => 0);
    c.setFooting('0,0', curb());
    const p = new Player({ axis: (a: string) => Number(a === 'KeyS'), isDown: () => false, pressed: () => false } as never, c);
    p.spawn(7, 50);
    let last = p.viewPos.y, step = 0;
    for (let k = 0; k < 400 && p.pos.x < 13; k++) {
      p.update(1 / 60, Math.PI / 2);
      if (k > 10) step = Math.max(step, Math.abs(p.viewPos.y - last));
      last = p.viewPos.y;
    }
    expect(p.pos.x).toBeGreaterThan(12);
    expect(step).toBeGreaterThan(0.001);
    expect(step).toBeLessThan(0.03);
    expect(p.viewPos.y).toBeCloseTo(0.17, 2);
    expect(p.pos.y).toBeCloseTo(0, 2);
  });

  it('kdo skočí z chodníku do vody, neplave výš o odstup chodníku', () => {
    let wet = false;
    const ground = { groundAt: () => wet ? { y: -3, water: true, bridge: false, level: 0 } : { y: 0, water: false, bridge: false, level: 0 },
      footLift: () => wet ? 0 : 0.17, resolve: (x: number, z: number) => ({ x, z, hit: false, nx: 0, nz: 0 }),
      limitAscent: (_x: number, _z: number, _from: number, to: number) => to, climbTarget: () => null, buildingSupportNear: () => undefined };
    const p = new Player({ axis: () => 0, isDown: () => false, pressed: () => false, takeEdges: () => [] } as never, ground as never);
    p.spawn(0, 0);
    for (let k = 0; k < 60; k++) p.update(1 / 60, 0);
    expect(p.viewPos.y - p.pos.y).toBeCloseTo(0.17, 2);
    wet = true;
    for (let k = 0; k < 240; k++) p.update(1 / 60, 0);
    expect(p.swimming).toBe(true);
    expect(p.viewPos.y).toBeCloseTo(p.pos.y, 3);
  });

  it.each(['skateboard', 'scooter'] as const)('%s po nástupu i za jízdy stojí na chodníku i s jezdcem', (kind) => {
    vi.stubGlobal('window', { addEventListener: () => {} });
    const c = collision(() => 0), scene = new Scene(), keys = new Set<string>();
    c.setFooting('0,0', curb());
    const input = { axis: () => 0, uiOpen: false, touchMode: false, isDown: (k: string) => keys.has(k), pressed: (k: string) => keys.has(k), takeEdges: () => [] };
    const p = new Player(input as never, c);
    p.spawn(20, 50);
    for (let k = 0; k < 60; k++) p.update(1 / 60, 0);
    const ride = new Skateboard({ player: p, input, hud: { notify: () => {} }, canTravel: true, collision: c, world: { tilesNear: () => [] }, scene } as unknown as GameCtx, new Group());
    ride.kind = kind;
    keys.add('KeyB'); expect(ride.update(1 / 60)).toBe(true); keys.clear();
    const model = scene.children.at(-1)!, body = p.avatar.root.position;
    expect(model.position.y).toBeCloseTo(0.17, 2);
    const above = body.y - model.position.y;
    keys.add('KeyW');
    for (let k = 0; k < 120; k++) {
      ride.update(1 / 60);
      expect(body.y - model.position.y).toBeCloseTo(above, 3);
      expect(model.position.y).toBeCloseTo(0.17, 2);
    }
    expect(p.pos.z).not.toBeCloseTo(50, 0);
    expect(above).toBeLessThan(0.2);
    vi.unstubAllGlobals();
  });

  it('ve svahu na Smíchově se boty neboří do vozovky, pěšiny ani chodníku', () => {
    const DATA = 'public/data', terrain = decodeTerrain(readFileSync(`${DATA}/terrain.bin`)), read = (x: number, z: number) => decodeTile(readFileSync(`${DATA}/world/${tileFile(x, z)}`));
    const edge = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => (i || j ? read(-5 + i, -1 + j).rails : [])));
    const geo = new RoadIndex(readRoads(`${DATA}/roads.bin`)).build(read(-5, -1), terrain, undefined, edge), c = collision((x, z) => blendedHeight(terrain, FAR, x, z));
    c.setFooting('t', footingOf(geo));
    c.setRaisedRoads('t', raisedOf(geo), { minX: -2500, minZ: -500, maxX: -2000, maxZ: 0 });
    const W = 250, top = new Float32Array(W * W).fill(-Infinity); // nejvyšší nakreslená plocha po dvou metrech
    for (const g of geo) if (g) for (let t = 0; t < g.index.length; t += 3) {
      const p = new Float32Array(9);
      for (let k = 0; k < 3; k++) p.set(g.position.subarray(g.index[t + k] * 3, g.index[t + k] * 3 + 3), k * 3);
      if (((g.road[g.index[t] * 4 + 3] >> 8) & 15) === KIND.stairRail) continue;
      const cell = (v: number, from: number, up: boolean) => Math.max(0, Math.min(W - 1, up ? Math.floor((v - from - 1) / 2) : Math.ceil((v - from - 1) / 2)));
      for (let i = cell(Math.min(p[0], p[3], p[6]), -2500, false); i <= cell(Math.max(p[0], p[3], p[6]), -2500, true); i++)
        for (let j = cell(Math.min(p[2], p[5], p[8]), -500, false); j <= cell(Math.max(p[2], p[5], p[8]), -500, true); j++) top[j * W + i] = Math.max(top[j * W + i], indexedRoofHeight(p, 0, -2499 + i * 2, -499 + j * 2) ?? -Infinity);
    }
    let n = 0, sunk = 0;
    top.forEach((y, k) => { if (y === -Infinity) return; const d = y - c.feetAt(-2499 + (k % W) * 2, -499 + Math.floor(k / W) * 2); n++; if (d > 0.03) sunk++; });
    expect(n).toBeGreaterThan(8000);
    expect(sunk / n).toBeLessThan(0.03); // s výškou země po trojúhelnících to bylo 10 %
  });

  it('v centru jsou nohy na chodníku, v pěší zóně, na pěšině i na přechodu do 3 cm od nakresleného povrchu', () => {
    const DATA = 'public/data', terrain = decodeTerrain(readFileSync(`${DATA}/terrain.bin`)), read = (x: number, z: number) => {
      const file = `${DATA}/world/${tileFile(x, z)}`;
      return existsSync(file) ? decodeTile(readFileSync(file)) : null;
    };
    const roads = new RoadIndex(readRoads(`${DATA}/roads.bin`));
    const edge = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => (i || j ? read(-1 + i, j)?.rails ?? [] : [])));
    // výška, kterou má zem ve hře s načteným okolím Prahy (Terrain.heightAt)
    const geo = roads.build(read(-1, 0)!, terrain, undefined, edge), c = collision((x, z) => blendedHeight(terrain, FAR, x, z));
    c.setFooting('t', footingOf(geo));
    c.setRaisedRoads('t', raisedOf(geo), { minX: -500, minZ: 0, maxX: 0, maxZ: 500 }); // plochy nad terénem jako ve hře
    const cells = new Map<number, { p: Float32Array; kind: number }[]>(), key = (x: number, z: number) => Math.floor(z / 4) * 4096 + Math.floor(x / 4);
    for (const g of geo) if (g) for (let t = 0; t < g.index.length; t += 3) {
      const p = new Float32Array(9), kind = (g.road[g.index[t] * 4 + 3] >> 8) & 15;
      for (let k = 0; k < 3; k++) p.set(g.position.subarray(g.index[t + k] * 3, g.index[t + k] * 3 + 3), k * 3);
      if (kind === KIND.stairRail) continue;
      for (let x = Math.floor(Math.min(p[0], p[3], p[6]) / 4); x <= Math.max(p[0], p[3], p[6]) / 4; x++)
        for (let z = Math.floor(Math.min(p[2], p[5], p[8]) / 4); z <= Math.max(p[2], p[5], p[8]) / 4; z++) { const k = z * 4096 + x, l = cells.get(k); if (l) l.push({ p, kind }); else cells.set(k, [{ p, kind }]); }
    }
    const top = (x: number, z: number) => {
      let y = -Infinity, kind = -1;
      for (const f of cells.get(key(x, z)) ?? []) { const h = indexedRoofHeight(f.p, 0, x, z); if (h !== undefined && h > y) { y = h; kind = f.kind; } }
      return { y, kind };
    };
    for (const [name, kind] of Object.entries({ chodník: KIND.sidewalk, 'pěší zóna': KIND.pedestrian, pěšina: KIND.footway, přechod: KIND.zebra })) {
      let n = 0, far = 0, was = 0;
      for (let x = -499.7; x < -0.5; x += 1.37) for (let z = 0.6; z < 499.5; z += 1.61) {
        const { y, kind: k } = top(x, z);
        // aspoň 20 cm od hrany pásu, na hraně noha přechází
        if (k !== kind || [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]].some(([a, b]) => top(x + a, z + b).kind !== kind)) continue;
        n++;
        if (Math.abs(c.feetAt(x, z) - y) > 0.03) far++;
        if (Math.abs(c.groundAt(x, z).y - y) > 0.03) was++;
      }
      // devět přechodů v dlaždici je podle OSM bez značení (crossing:markings=no, ortofoto ČÚZK na nich zebru neukazuje), a proto se nekreslí
      expect(n, name).toBeGreaterThan(kind === KIND.zebra ? 200 : 300);
      expect(was / n, name).toBeGreaterThan(0.8);
      expect(far / n, name).toBeLessThan(0.02);
    }
    // zákazník u výlohy stojí těsně před zdí domu
    let shop = 0, off = 0;
    for (const { p, minH } of read(-1, 0)!.buildings) if (!minH) for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], len = Math.hypot(dx, dz);
      if (len < 3) continue;
      for (const side of [0.8, -0.8]) {
        const x = (p[i] + p[j]) / 2 + dz / len * side, z = (p[i + 1] + p[j + 1]) / 2 - dx / len * side, { y, kind } = top(x, z);
        if (kind !== KIND.sidewalk && kind !== KIND.pedestrian || [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]].some(([a, b]) => top(x + a, z + b).kind !== kind)) continue;
        shop++;
        if (Math.abs(c.feetAt(x, z) - y) > 0.03) off++;
      }
    }
    expect(shop).toBeGreaterThan(200);
    expect(off / shop, 'u výloh').toBeLessThan(0.02);
  });
});
