import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Polyline } from '../../src/core/util';
import { sampleHeight } from '../../src/world/heightfield';
import { terrainSurface } from '../../src/roads/roadGeometry';
import { Collision } from '../../src/world/Collision';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { inUjezdCut } from '../../src/world/ujezdCut';
import { CUT_END, CUT_WALL, FunicularCut, UJEZD_EXIT } from '../../src/transit/funicularCut';
import { FunicularCutWalls } from '../../src/transit/funicularCutWalls';
import { FunicularHall, HALL_HALF, HALLS } from '../../src/transit/funicularHalls';
import { FunicularPlatform, PLATFORM_EDGE, PLATFORM_SIDES } from '../../src/transit/funicularPlatforms';
import { SLAB_HALF } from '../../src/transit/funicularTrack';

const terrain = decodeTerrain(readFileSync('public/data/terrain.bin')), raw = (x: number, z: number) => sampleHeight(terrain, x, z);
const drawn = (x: number, z: number) => Math.max(raw(x, z), terrainSurface(terrain, x, z));
const up = JSON.parse(readFileSync('public/data/transit.json', 'utf8')).routes.find((r: { mode: string }) => r.mode === 'funicular').variants
  .find((v: { stops: { name: string }[] }) => v.stops[0].name === 'Újezd');
const cut = new FunicularCut(new Polyline(up.shape), 1.75, raw), walls = new FunicularCutWalls(cut, drawn), ground = (x: number, z: number) => cut.surface(x, z, drawn(x, z));
const at = (s: number, u: number): [number, number] => { const [x, z, h] = cut.sample(s); return [x + Math.cos(h) * u, z - Math.sin(h) * u]; };
const spec = HALLS['Újezd'], sides = PLATFORM_SIDES['Újezd'].map((s) => new FunicularPlatform(cut.pose, s, ground, spec.platform)), hall = new FunicularHall(spec, cut.pose, sides, ground, cut.exit);

it('zdi zakryjí celý okraj výřezu od stanice po konec zářezu a do kolejiště nezasahují', () => {
  const P = walls.brick.position;
  expect((P.length + walls.rest.position.length) / 9).toBeLessThan(2200);
  expect([...P, ...walls.rest.position].every(Number.isFinite)).toBe(true);
  expect(walls.brick.uv.length / 2).toBe(P.length / 3);
  for (let i = 0; i < P.length; i += 3) expect(Math.abs(cut.at(P[i], P[i + 2]).u)).toBeGreaterThan(SLAB_HALF + 0.2);
  // koruna leží nad okrajem terénu, i pod lávkou, kde končí pod její deskou
  for (let s = 9.5; s < CUT_END - 0.1; s += 0.5) for (const side of [-1, 1]) {
    const [x, z] = at(s, side * 3), top = Math.max(...walls.segs.filter((q) => q.id === -7102 && Math.sign(cut.at(q.ax, q.az).u) === side && Math.min(q.ax, q.bx) <= x + 1e-6 && Math.max(q.ax, q.bx) >= x - 1e-6).map((q) => q.top));
    expect(top, `${s} ${side}`).toBeGreaterThan(x > -1296.9 && x < -1292.6 ? 18.5 : drawn(x, z));
    if (x > -1296.7 && x < -1292.8) expect(top).toBeLessThan(19);
  }
});

it('hala končí před domem a zakryje výřez stanice', () => {
  expect(1.75 - cut.sections.at(-1)!.s).toBeCloseTo(spec.d[1] + 0.2, 2);
  for (const d of [-6.9, 0, 8, 12]) for (const u of [-3.35, 3.35]) expect(inUjezdCut(...hall.world(u, d))).toBe(true);
});

it('výřez terénu ani schody východu neleží pod žádným domem, který se kreslí', () => {
  const inside = (x: number, z: number, p: ArrayLike<number>) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > z) !== (p[j + 1] > z) && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
  const houses = decodeTile(readFileSync('public/data/world/t_-3_1.bin')).buildings.filter((b) => !isHiddenBuilding(b));
  let n = 0;
  for (let x = -1300; x < -1240; x += 0.2) for (let z = 525; z < 560; z += 0.2) if (inUjezdCut(x, z)) { n++; expect(houses.find((b) => inside(x, z, b.p))?.id, `${x.toFixed(1)} ${z.toFixed(1)}`).toBeUndefined(); }
  expect(n).toBeGreaterThan(5000);
});

it('z ulice U Lanové dráhy se mezi skutečnými domy a po schodech dojde na obě nástupiště a do zářezu se nespadne', () => {
  const tile = decodeTile(readFileSync('public/data/world/t_-3_1.bin')), water = { pool: () => 0, levels: [0], isWater: () => false }, world = { bbox: { minX: -2000, minZ: 0, maxX: 0, maxZ: 1500 }, heightAt: raw, water };
  const collision = new Collision(world as never, { walls: [], deckAt: () => null } as never, tile.roads.filter((r) => r.bp).map((r) => r.p));
  const houses = tile.buildings.filter((b) => !isHiddenBuilding(b)).map((rec) => {
    let base = Infinity;
    for (let i = 0; i < rec.p.length; i += 2) base = Math.min(base, raw(rec.p[i], rec.p[i + 1]));
    return { rec, base, top: base + rec.h };
  });
  expect(houses.some((h) => h.rec.id === 519682728)).toBe(true);
  collision.addTile('t_-3_1', houses as never, tile.roads as never);
  collision.trenchFloor = (x, z) => cut.height(x, z);
  collision.addSegs('cut', walls.segs); collision.addSegs('hall', hall.segs); collision.addSegs('platforms', sides.flatMap((p) => p.segs));
  collision.sportSurfaces.push((x, z) => { for (const p of sides) { const y = p.heightAt(x, z); if (y !== undefined) return y; } return undefined; });
  // osa podle cest 164469262, 1142103904 a 390797489 z OSM, pak dveře, obě ramena a přechod za vozem; každý krok do 25 cm
  const E = UJEZD_EXIT, m = (E.far + E.near) / 2, n = (E.d0 + E.d1) / 2;
  for (const side of [-1, 1]) {
    const path: [number, number][] = [[9.2, 60.5], [-1.3, 53.7], [-3.7, 47.5], [-6.8, 39.3], [m, 24.4], [m, n], [side * (PLATFORM_EDGE + 0.9), n], [side * (PLATFORM_EDGE + 0.9), -5.8]];
    let y = collision.groundAt(...hall.world(...path[0])).y, low = y;
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1], path[i]], steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1);
      for (let k = 1; k <= steps; k++) {
        const u = a[0] + (b[0] - a[0]) * k / steps, d = a[1] + (b[1] - a[1]) * k / steps, [x, z] = hall.world(u, d), g = collision.groundAt(x, z, y + 0.6).y, r = collision.resolve(x, z, 0.3, g, 1.8);
        expect(Math.abs(g - y), `výška ${side} u=${u.toFixed(1)} d=${d.toFixed(1)}`).toBeLessThan(0.26); expect(Math.hypot(r.x - x, r.z - z), `stěna ${side} u=${u.toFixed(1)} d=${d.toFixed(1)}`).toBeLessThan(0.02);
        y = g; low = Math.min(low, y);
      }
    }
    expect(low).toBeCloseTo(cut.landing, 2); expect(y).toBeGreaterThan(12);
  }
  // ze schodů, podesty ani chodby se stěnou neprojde pod terén ani do domu
  for (const [u, d, du, dd] of [[-6, n, 0, 1], [-6, n, 0, -1], [m, n, -1, 0], [m, n, 0, -1], [m, 14, 1, 0], [m, 14, -1, 0], [m, 17, 1, 0]] as const) {
    let p = hall.world(u, d);
    for (let k = 0; k < 40; k++) { const [x, z] = p, f = hall.world(0, 0), t = hall.world(du * 0.08, dd * 0.08), r = collision.resolve(x + t[0] - f[0], z + t[1] - f[1], 0.3, cut.height(x, z) ?? 0, 1.8); p = [r.x, r.z]; }
    expect(cut.height(...p), `${u} ${d} → ${du} ${dd}`).toBeDefined();
  }
  // z trávníku kolmo k trati: plot, zeď haly nebo lávka zastaví dřív, než terén končí
  for (let s = -9.9; s < CUT_END; s += 1.3) for (const side of [-1, 1]) {
    const [bx] = at(s, 0);
    if (bx > -1297.1 && bx < -1292.4) continue; // lávka má vlastní zábradlí
    const annex = side > 0 && 1.75 - s > 7.8; // tady stojí budova východu
    let u = side * (annex ? 17 : 6), p = at(s, u);
    for (let k = 0; k < (annex ? 200 : 60); k++) { u -= side * 0.08; const q = at(s, 0), h = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, x = p[0] + (q[0] - p[0]) / h * 0.08, z = p[1] + (q[1] - p[1]) / h * 0.08, r = collision.resolve(x, z, 0.3, collision.groundAt(p[0], p[1]).y, 1.8); p = [r.x, r.z]; }
    expect(Math.abs(cut.at(...p).u), `${s.toFixed(1)} ${side}`).toBeGreaterThan(annex ? 13.5 : CUT_WALL + 0.3);
  }
});

it('z podesty východu není vedle dveří do haly škvíra ven', () => {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(hall.position, 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial()), at = (u: number, y: number, d: number) => new THREE.Vector3(hall.world(u, d)[0], y, hall.world(u, d)[1]);
  const eye = at(-10.2, cut.exit.landing + 3.3, 11.4);
  for (let h = 0.2; h < 2; h += 0.3) for (let d = 11.86; d < 11.92; d += 0.004) {
    const to = at(-HALL_HALF, cut.exit.landing + h, d), dir = to.clone().sub(eye), hit = new THREE.Raycaster(eye, dir.clone().normalize()).intersectObject(mesh)[0];
    expect(hit, `${d}`).toBeDefined(); expect(hit.distance, `${d} ${h}`).toBeLessThan(dir.length() + 0.6);
  }
});
