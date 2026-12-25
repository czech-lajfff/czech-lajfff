import { readFileSync } from 'node:fs';
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { CUT_HALF, FunicularCut } from '../../src/transit/funicularCut';
import { Bridges } from '../../src/world/Bridges';
import { FOOTBRIDGE_DECK, FOOTBRIDGE_SOFFIT, FUNICULAR_FOOTBRIDGE, UJEZD_FOOTBRIDGE, WALL_FOOTBRIDGE, funicularFootbridge } from '../../src/world/funicularFootbridge';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import type { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const data = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin')), g = (x: number, z: number) => sampleHeight(dmr, x, z);
const water = new RiverMask(base.water, readRiver(), base.bbox);
const terrain = { bbox: base.bbox, water, heightAt: g, bankAt: g, isWater: (x: number, z: number) => water.isWater(x, z),
  waterLevelAt: (x: number, z: number) => water.levelAt(x, z), waterLevelAsl: dmr.waterLevelAsl } as Terrain;
const roads = base.bridges.filter((r) => r.id === FUNICULAR_FOOTBRIDGE);
const bridges = new Bridges({ ...base, bridges: roads, bridgeRails: [] }, terrain), model = funicularFootbridge(UJEZD_FOOTBRIDGE, roads, g)!;
const up = JSON.parse(data('transit.json').toString()).routes.find((r: { mode: string }) => r.mode === 'funicular').variants
  .find((v: { stops: { name: string }[] }) => v.stops[0].name === 'Újezd');
const track = new Polyline(up.shape), cut = new FunicularCut(track, 1.75, g);
const hit = (x: number, y: number, z: number, d: Vector3) => new Raycaster(new Vector3(x, y, z), d, 0, 30).intersectObject(bridges.group, true)[0];
const DOWN = new Vector3(0, -1, 0), UP = new Vector3(0, 1, 0), X = -1294.75, Z = 539;

describe('lávka nad tratí lanovky u Újezdu', () => {
  it('nad zářezem je tenká a nikde nesahá pod domluvenou výšku', () => {
    for (let s = 20; s < 60; s += 0.25) for (let u = -CUT_HALF; u <= CUT_HALF; u += 0.25) {
      const [cx, cz, h] = cut.sample(s), x = cx + Math.cos(h) * u, z = cz - Math.sin(h) * u;
      if (cut.height(x, z) === undefined || model.floorAt(x, z) === null) continue;
      expect(model.floorAt(x, z)).toBe(FOOTBRIDGE_DECK);
      expect(hit(x, 15, z, UP).point.y, `${x} ${z}`).toBeCloseTo(FOOTBRIDGE_SOFFIT, 3);
    }
    expect(hit(X, 15, Z, UP).point.y).toBeCloseTo(FOOTBRIDGE_SOFFIT, 3);
    expect(FOOTBRIDGE_DECK - FOOTBRIDGE_SOFFIT).toBeLessThanOrEqual(0.25);
  });

  it('po celé šířce se na ni z obou cest plynule vyjde a kolize drží nakreslenou plochu', () => {
    for (const dx of [-1.7, -0.9, 0, 0.9, 1.7]) {
      let last = g(X + dx, 531);
      for (let z = 531; z <= 547; z += 0.1) {
        const deck = bridges.deckAt(X + dx, z), y = Math.max(deck ?? -Infinity, g(X + dx, z));
        expect(Math.abs(y - last), `skok v ${dx}, ${z}`).toBeLessThan(0.06);
        if (deck !== null) expect(hit(X + dx, 19.9, z, DOWN).point.y, `kresba v ${dx}, ${z}`).toBeCloseTo(deck, 1);
        last = y;
      }
    }
    expect(bridges.deckAt(X, 530)).toBeNull();
    expect(bridges.deckAt(X, 548)).toBeNull();
    // terén deskou nikde neprorůstá
    for (let z = 536; z < 542.2; z += 0.3) for (const dx of [-1.8, 0, 1.8]) expect(g(X + dx, z)).toBeLessThan(FOOTBRIDGE_DECK);
  });

  it('zábradlím je vidět, ale projít se jím nedá', () => {
    let blocked = 0, rays = 0;
    for (let z = 535.5; z < 542.5; z += 0.013) { rays++; if (hit(X, 19.9, z, new Vector3(1, 0, 0))) blocked++; }
    expect(blocked / rays).toBeGreaterThan(0.1);
    expect(blocked / rays).toBeLessThan(0.3);
    expect(bridges.walls).toHaveLength(2);
    expect(bridges.parapets).toHaveLength(2);
    for (const w of bridges.walls) {
      expect(w.top - FOOTBRIDGE_DECK).toBeCloseTo(1.1, 5);
      expect(w.base).toBeGreaterThan(FOOTBRIDGE_SOFFIT);
      expect(Math.min(w.az, w.bz)).toBeLessThan(535.5);
      expect(Math.max(w.az, w.bz)).toBeGreaterThan(542.5);
    }
  });

  it('má rozumný počet trojúhelníků a bez cesty z OSM se nestaví', () => {
    const count = [model.deck, ...model.rails, ...model.detail].reduce((sum, q) => sum + q.index!.count / 3, 0);
    expect(count).toBeLessThan(1200);
    const far = [model.deck, ...model.rails].reduce((sum, q) => sum + q.index!.count / 3, 0);
    expect(far).toBeLessThan(180);
    expect(new Raycaster(new Vector3(X, 25, Z), DOWN).intersectObject(new Mesh(model.deck, new MeshBasicMaterial()))[0].point.y).toBeCloseTo(FOOTBRIDGE_DECK, 5);
    expect(funicularFootbridge(UJEZD_FOOTBRIDGE, [], g)).toBeNull();
  });
});

describe('lávka nad tratí lanovky u Hladové zdi', () => {
  const way = base.bridges.filter((r) => r.id === WALL_FOOTBRIDGE.id), wall = new Bridges({ ...base, bridges: way, bridgeRails: [] }, terrain), m = funicularFootbridge(WALL_FOOTBRIDGE, way, g)!;
  // kolej OSM 377656138 v místě lávky, poloviční šířka zářezu domluvená s tratí 3 m
  const [ax, az, bx, bz] = [-1643.3, 593, -1736.8, 611.7], len = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / len, tz = (bz - az) / len, CUT = 3;
  const down = (x: number, z: number) => new Raycaster(new Vector3(x, 140, z), DOWN, 0, 40).intersectObject(wall.group, true)[0];

  it('nad celou šířkou zářezu má rovnou tenkou desku ve výšce domluvené s tratí', () => {
    let over = 0;
    for (let s = 40; s < 60; s += 0.2) for (let u = -CUT; u <= CUT; u += 0.25) {
      const x = ax + tx * s - tz * u, z = az + tz * s + tx * u;
      if (m.floorAt(x, z) === null) continue;
      over++;
      expect(m.floorAt(x, z)).toBe(126.4);
      const under = new Raycaster(new Vector3(x, 122, z), UP, 0, 10).intersectObject(wall.group, true)[0];
      expect(under.point.y, `${x} ${z}`).toBeCloseTo(126.15, 3);
    }
    // šířka 4 m měřená kolmo k cestě, podél trati o něco víc
    expect(over).toBeGreaterThan(450);
  });

  it('nájezdy nemají skok ani příkrý sklon a kolize drží nakreslenou plochu', () => {
    const p = way[0].p, L = Math.hypot(p[4] - p[0], p[5] - p[1]), ux = (p[4] - p[0]) / L, uz = (p[5] - p[1]) / L;
    for (const u of [-1.7, -0.8, 0, 0.8, 1.7]) {
      let last = NaN;
      for (let s = -21.03; s <= 32; s += 0.1) {
        const x = p[0] + s * ux - u * uz, z = p[1] + s * uz + u * ux, deck = wall.deckAt(x, z), y = Math.max(deck ?? -Infinity, g(x, z));
        if (!Number.isNaN(last)) expect(Math.abs(y - last), `skok v ${u}, ${s.toFixed(1)}`).toBeLessThan(0.06);
        if (deck !== null) expect(Math.abs(down(x, z).point.y - deck), `kresba v ${u}, ${s.toFixed(1)}`).toBeLessThan(0.05);
        last = y;
      }
    }
    for (const s of m.guards) expect(Math.abs(s.hb - s.ha) / Math.hypot(s.bx - s.ax, s.bz - s.az)).toBeLessThan(0.15);
  });

  it('zábradlí drží všude, kde je nájezd víc než 0,6 m nad terénem', () => {
    const p = way[0].p, L = Math.hypot(p[4] - p[0], p[5] - p[1]), ux = (p[4] - p[0]) / L, uz = (p[5] - p[1]) / L;
    for (const side of [-1, 1]) for (let s = -20; s <= 31; s += 0.25) {
      const u = side * 1.94, x = p[0] + s * ux - u * uz, z = p[1] + s * uz + u * ux, y = m.floorAt(x, z);
      if (y === null || y - g(x, z) < 0.6) continue;
      const held = m.guards.some((q) => { const l = Math.hypot(q.bx - q.ax, q.bz - q.az), t = ((x - q.ax) * (q.bx - q.ax) + (z - q.az) * (q.bz - q.az)) / l; return t > -0.02 && t < l + 0.02 && Math.abs((x - q.ax) * (q.bz - q.az) - (z - q.az) * (q.bx - q.ax)) / l < 0.05; });
      expect(held, `bez zábradlí v ${side}, ${s}`).toBe(true);
    }
    const count = [m.deck, ...m.rails, ...m.detail].reduce((sum, q) => sum + q.index!.count / 3, 0), far = [m.deck, ...m.rails].reduce((sum, q) => sum + q.index!.count / 3, 0);
    expect(count).toBeLessThan(2200);
    expect(far).toBeLessThan(560);
  });
});
