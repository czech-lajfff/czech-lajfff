// Průchody Hradem nad vydanými daty: osy z OSM, skutečné otvory v hmotě i v plášti Ultra a uzavřená chodba mezi nimi.
import { preparedTest } from '../lib/preparedTest';
import { inStages } from '../lib/inStages';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, tileFile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { CUT_HALF } from '../../src/world/buildingContainment';
import { castleGateSlab, castleHallLights, castleHallWalls, castleRounds, castleTriangles, HALL_COLOR, palaceHalls, toWorld } from '../../src/world/castle/castleMesh';
import { NearFacadeIndex } from '../../src/world/nearFacadeIndex';
import { CASTLE_PASSAGES, HALF, hallFaces, hallFronts, hallHalf, hallOutline, hallPortals, hallSides, ROOM, type Portal } from '../../src/world/castle/castlePassages';
import { CASTLE_ULTRA, GATE, PALACE_PARTS, type P2 } from '../../src/world/castle/castlePlan';
import { Collision } from '../../src/world/Collision';
import { lampFalloff } from '../../src/world/lampLight';
import { sampleHeight } from '../../src/world/heightfield';
import { DAY_CODE, passageDayGLSL, passageDaylight } from '../../src/world/passageDay';
import { INDOOR_FLOOR } from '../../src/world/passageFloor';
import { PASSAGE_H, PASSAGE_PLASTER, PASSAGE_SIDE, passageGLSL } from '../../src/world/passageShape';
import { passagePlaster } from '../../src/world/ultra/passagePlaster';
import { applySnow } from '../../src/world/surfaceWeather';
import { Mason } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { parseStatues } from '../../src/world/ultra/landmarks/statues';

const read = (f: string): ArrayBuffer => Uint8Array.from(readFileSync(new URL(`../../public/data/${f}`, import.meta.url))).buffer;
const terrain = decodeTerrain(unpackTerrainSync(read('terrain.bin'))), ways = decodeBase(read('world/base.bin')).passages;
const height = (p: P2): number => sampleHeight(terrain, ...toWorld(...p));
const mix = (a: P2, b: P2, t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const world = ([u, v]: P2, y: number): THREE.Vector3 => { const [x, z] = toWorld(u, v); return new THREE.Vector3(x, y, z); };

const material = new THREE.MeshBasicMaterial();
const mesh = (name: string, position: ArrayLike<number>, index?: ArrayLike<number>): THREE.Mesh => {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(position), 3));
  if (index) g.setIndex(Array.from(index));
  const m = new THREE.Mesh(g, material); m.name = name; return m;
};
const hull = mesh('hmota', castleTriangles(3367557, false, [])!.flatMap((t) => t.p));
const raw = inflateSync(readFileSync('public/models/ultra/sochy-hrad.bin')), statues = parseStatues(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
const shells = (['hradNadvori1', 'hradNadvori2'] as const).flatMap((key) => {
  const m = new Mason(0), [cu, cv] = CASTLE_ULTRA[key].c; MODELS[key].build(m, statues); const { base, fine } = m.pack();
  return [base, fine].flatMap((g) => (g ? [mesh(key, Array.from({ length: g.position.length / 3 }, (_, i) => world([g.position[i * 3] + cu, g.position[i * 3 + 2] + cv], g.position[i * 3 + 1]).toArray()).flat(), g.index)] : []));
});
const LEVELS: [string, THREE.Mesh[]][] = [['běžná', [hull]], ['Ultra', [hull, ...shells]]];
const cast = (from: THREE.Vector3, dir: THREE.Vector3, list: THREE.Mesh[], far = Infinity) => new THREE.Raycaster(from, dir.clone().normalize(), 0, far).intersectObjects(list)[0];

function palace(at: (x: number, z: number) => number): { crossed: number[]; collision: Collision } {
  const recs = [-4, -3].flatMap((tx) => [-2, -1].flatMap((tz) => decodeTile(read(`world/${tileFile(tx, tz)}`)).buildings)).filter((b) => b.id === 3367557 || b.id === 1052956887 || b.id === 479512076);
  const collision = new Collision({ bbox: { minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 }, heightAt: at, water: { pool: () => 0, levels: [0] } } as never, { walls: [], deckAt: () => null } as never);
  collision.addTile('hrad', recs.map((rec) => { const base = Math.min(...Array.from({ length: rec.p.length / 2 }, (_, i) => at(rec.p[i * 2], rec.p[i * 2 + 1]))); return { rec, base, top: base + rec.h }; }) as never);
  const cross = (a: number[], b: number[], c: number[]): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const hit = (p: ArrayLike<number>): boolean => { for (const rec of recs) for (let i = 0; i + 3 < p.length; i += 2) for (let j = 0, n = rec.p.length; j < n; j += 2) { const [a, b, c, d] = [[p[i], p[i + 1]], [p[i + 2], p[i + 3]], [rec.p[j], rec.p[j + 1]], [rec.p[(j + 2) % n], rec.p[(j + 3) % n]]]; if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return true; } return false; };
  // Býčí schodiště (92918342, 1118580972) vede pod zemí, v průčelí nad ním otvor není
  return { crossed: ways.filter((w) => !w.layer && hit(w.p)).map((w) => w.id), collision };
}

const sideLength = ({ wall, seg }: Portal): number => { const { p } = PALACE_PARTS.get(3367557)!().walls[wall]; return Math.hypot(p[seg + 1][0] - p[seg][0], p[seg + 1][1] - p[seg][1]); };

describe('průchody Hradem', () => {
  it('osy odpovídají OSM, dlažba DMR a šířka výřezu v kolizích', () => {
    expect(HALF).toBe(CUT_HALF);
    for (const { way, a, b, floor } of CASTLE_PASSAGES) {
      const p = ways.find((r) => r.id === way)!.p, n = p.length;
      for (const [at, x, z] of [[a, p[0], p[1]], [b, p[n - 2], p[n - 1]]] as const) { const q = toWorld(...at); expect(Math.hypot(q[0] - x, q[1] - z), `cesta ${way}`).toBeLessThan(0.05); }
      expect(Math.abs(height(a) - floor[0])).toBeLessThan(0.05); expect(Math.abs(height(b) - floor[1])).toBeLessThan(0.05);
    }
  });
  it('otvory leží u konců osy, odsunuté nejvýš o 0,8 m', () => {
    for (const { way, ends } of palaceHalls()) {
      const { a, b } = CASTLE_PASSAGES.find((q) => q.way === way)!, l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (const { at } of ends) expect(Math.abs((at[0] - a[0]) * (b[1] - a[1]) - (at[1] - a[1]) * (b[0] - a[0])) / l, `cesta ${way}`).toBeLessThan(0.8);
    }
  });
  it.each(LEVELS)('z I. nádvoří je v ose Matyášovy brány vidět až přes druhý dvůr (%s)', (_, list) => {
    const eye = new THREE.Vector3(-1645, 73.5, -248);
    const hall = palaceHalls().find(h => h.way === 26426943)!;
    const axis = world(hall.ends[0].at, eye.y).sub(eye);
    const hit = cast(eye, axis, list);
    // Od ústí na II. nádvoří zbývá k protějšímu křídlu přes 40 m.
    expect(hit?.distance).toBeGreaterThan(axis.length() + 35);
  });

  for (const [level, list] of LEVELS) preparedTest(`zepředu je vidět skrz na druhé nádvoří (${level})`, palaceHalls().length * 3, function* () {
    for (const { way, ends: [p, q], crown } of palaceHalls()) for (const k of [-1.2, 0, 1.2]) for (const h of k ? [0.5, 1.7, 2.2] : [0.5, 1.7, 3]) for (const [s, e] of [[p, q], [q, p]]) {
      if (h === 0.5 && s === p) yield;
      // rovnoběžně s chodbou od 3 m před otvorem po 3 m za druhým
      const d = [e.at[0] - s.at[0], e.at[1] - s.at[1]], l = Math.hypot(...d), n: P2 = [-d[1] / l * k, d[0] / l * k];
      const from = mix(s.at, e.at, -3 / l), to = mix(s.at, e.at, 1 + 3 / l), y = Math.max(s.floor, e.floor) + h;
      const A = world([from[0] + n[0], from[1] + n[1]], y), B = world([to[0] + n[0], to[1] + n[1]], y), hit = cast(A, B.clone().sub(A), list, A.distanceTo(B));
      expect(hit && `${hit.object.name} ${hit.distance.toFixed(2)} m`, `cesta ${way}, ${k} m od osy, ${h} m nad dlažbou, vrchol ${crown}`).toBeUndefined();
    }
  });
  // chodbu kreslí jen hmota, plášť Ultra na ní nic neotevírá
  for (const t of [0.04, 0.3, 0.5, 0.8, 0.96]) {
    it.each(palaceHalls())(`z chodby není vidět skrz zdi, poloha ${t}, cesta $way`, hall => {
      const { way, ends: [p, q], floor } = hall;
      const c = mix(p.at, q.at, t), eye = world(c, floor[0] + (floor[1] - floor[0]) * t + 1.7);
      for (let i = 0; i < 48; i++) for (const up of [0, 0.35, 0.8, 1.4]) {
        const a = i / 48 * Math.PI * 2, dir = new THREE.Vector3(Math.cos(a), up, Math.sin(a)), hit = cast(eye, dir, [hull]);
        // paprsek smí ven jen otvorem na konci: protne jeho rovinu uvnitř šířky a pod klenbou
        const out = hallPortals(hall).some((e) => {
          const o = world(e.at, 0), w = world([e.at[0] + e.dir[0], e.at[1] + e.dir[1]], 0).sub(o), nn = new THREE.Vector3(-w.z, 0, w.x), s = o.clone().sub(eye).dot(nn) / dir.dot(nn);
          return s > 0 && Math.abs(eye.clone().addScaledVector(dir, s).sub(o).dot(w)) < e.half + 0.12;
        });
        if (!out) expect(hit?.distance ?? Infinity, `cesta ${way}, místo ${t}, směr ${i} / ${up}`).toBeLessThan(40);
      }
    });
  }
  it('klenba nechá volnou výšku průchodu a boční stěny kolizí leží na stěnách chodby', () => {
    for (const h of palaceHalls()) {
      expect(h.crown - Math.max(...h.floor)).toBeGreaterThan(PASSAGE_H);
      const [l, r] = hallSides(h); for (const i of [0, 1]) expect(Math.hypot(l[i][0] - r[i][0], l[i][1] - r[i][1])).toBeCloseTo(2 * hallHalf(h), 6);
    }
    expect(castleHallWalls(3367557).length).toBe(palaceHalls().reduce((n, h) => n + hallOutline(h).length + hallFronts(h).length, 0)); expect(castleHallWalls(1)).toEqual([]);
  });
  it('postava projde každým otvorem po celé délce chodby a vedle něj ji zeď zastaví', () => {
    const at = (x: number, z: number) => sampleHeight(terrain, x, z), { crossed, collision } = palace(at);
    // každá cesta OSM skrz obrys má svůj otvor, jinou by zeď přehradila
    expect(crossed.filter((id) => !CASTLE_PASSAGES.some((q) => q.way === id))).toEqual([]);
    const walk = (a: P2, b: P2, r = 0.35): number => {
      const [ax, az] = toWorld(...a), [bx, bz] = toWorld(...b), l = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / l, dz = (bz - az) / l; let x = ax, z = az;
      for (let i = 0; i < l / 0.1 + 20; i++) { const q = collision.resolve(x + dx * 0.1, z + dz * 0.1, r, at(x, z)); x = q.x; z = q.z; if ((x - ax) * dx + (z - az) * dz >= l - 0.1) return 0; }
      return l - (x - ax) * dx - (z - az) * dz;
    };
    const holes = palaceHalls().flatMap(hallPortals);
    for (const { way, ends: [p, q], doors } of palaceHalls()) for (const [s, e] of [[p, q], [q, p]]) {
      const l = Math.hypot(e.at[0] - s.at[0], e.at[1] - s.at[1]), d: P2 = [(e.at[0] - s.at[0]) / l, (e.at[1] - s.at[1]) / l];
      const from = (k: number, t: number): P2 => [s.at[0] + s.dir[0] * k + d[0] * t, s.at[1] + s.dir[1] * k + d[1] * t];
      for (const k of [-0.8, 0, 0.8]) expect(walk(from(k, -1.5), from(k, l + 1.5)), `cesta ${way}, ${k} m od osy`).toBe(0);
      for (const t of [0.3, l / 2, l - 0.3]) expect(collision.inside(...toWorld(...from(0, t)), at(...toWorld(...from(0, t))) + 0.5), `cesta ${way}, uvnitř ${t}`).toBe(false);
      for (const k of [-6, -4, -2.4, 2.4, 4, 6]) {
        const m = from(k, 0);
        // jen kde je opravdu souvislá zeď téhož průčelí a ne sousední otvor
        if (s.u + k < 0.5 || s.u + k > sideLength(s) - 0.5 || holes.some((o) => o !== s && Math.hypot(o.at[0] - m[0], o.at[1] - m[1]) < 2.4)) continue;
        // zvenku i zevnitř, pěšky, na kole i autem
        for (const r of [0.35, 0.5, 1]) for (const [t0, t1] of [[-1.5, 1.5], [1.5, -1.5]]) expect(walk(from(k, t0), from(k, t1), r), `cesta ${way}, zeď ${k} m vedle osy, směr ${t1}, poloměr ${r}`).toBeGreaterThan(0.5);
      }
    }
  });
  it('světlo svítidel dopadá na dlažbu uvnitř chodby, pod nimi nejvíc a mezi nimi nejvýš na 60 %', () => {
    const lights = castleHallLights(3367557); expect(castleHallLights(1)).toEqual([]);
    for (const h of palaceHalls().filter((q) => !q.doors.length)) {
      const [a, b] = h.ends.map((e) => toWorld(...e.at)), l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const own = lights.map((q) => ({ ...q, s: ((q.x - a[0]) * (b[0] - a[0]) + (q.z - a[1]) * (b[1] - a[1])) / l, off: Math.abs((q.x - a[0]) * (b[1] - a[1]) - (q.z - a[1]) * (b[0] - a[0])) / l })).filter((q) => q.off < 0.05 && q.s > 0 && q.s < l);
      expect(own.length, `cesta ${h.way}`).toBeGreaterThan(0);
      const at = (s: number) => own.reduce((sum, q) => sum + q.power * lampFalloff(Math.abs(q.s - s), q.h), 0);
      // výška svítidla určuje jen paprsky ke zdem 1,5 m nad dlažbou, v dlouhé chodbě se terén od přímky mezi konci liší až o 0,35 m
      for (const q of own) { expect(Math.abs(q.y - sampleHeight(terrain, q.x, q.z)), `cesta ${h.way}`).toBeLessThan(0.5); expect(at(q.s)).toBeGreaterThan(1); }
      for (let i = 1; i < own.length; i++) expect(at((own[i - 1].s + own[i].s) / 2), `cesta ${h.way}`).toBeLessThan(0.6 * at(own[i].s));
    }
  });
  it('postranními vchody Matyášovy brány se projde oběma směry, pilíře mezi nimi zastaví a uvnitř je volno', () => {
    const at = (x: number, z: number) => sampleHeight(terrain, x, z), { collision } = palace(at), hall = palaceHalls().find((h) => h.doors.length)!;
    expect(palaceHalls().filter((h) => h.doors.length)).toHaveLength(1); expect(hall.doors).toHaveLength(2);
    const walk = (a: P2, b: P2, r = 0.35): number => {
      const [ax, az] = toWorld(...a), [bx, bz] = toWorld(...b), l = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / l, dz = (bz - az) / l; let x = ax, z = az;
      for (let i = 0; i < l / 0.1 + 20; i++) { const q = collision.resolve(x + dx * 0.1, z + dz * 0.1, r, at(x, z)); x = q.x; z = q.z; if ((x - ax) * dx + (z - az) * dz >= l - 0.1) return 0; }
      return l - (x - ax) * dx - (z - az) * dz;
    };
    const centre = mix(hall.ends[0].at, hall.ends[1].at, 0.5), all = hallPortals(hall);
    for (const [p, q] of [...hall.doors, hall.ends]) for (const [s, e] of [[p, q], [q, p]]) {
      const l = Math.hypot(e.at[0] - s.at[0], e.at[1] - s.at[1]);
      expect(walk(mix(s.at, e.at, -1.5 / l), mix(s.at, e.at, 1 + 1.5 / l)), `${s.u} → ${e.u}`).toBe(0);
    }
    for (const p of all) {
      // z prostory každým otvorem ven a mezi otvory narazí do pilíře
      const inner = mix(p.at, centre, 0.25); expect(collision.inside(...toWorld(...inner), 72.7)).toBe(false);
      const side = Math.sign((centre[0] - p.at[0]) * -p.dir[1] + (centre[1] - p.at[1]) * p.dir[0]), along = (s: number, d: number): P2 => [p.at[0] + p.dir[0] * s - p.dir[1] * side * d, p.at[1] + p.dir[1] * s + p.dir[0] * side * d];
      expect(walk(along(0, -1.5), along(0, 1.5))).toBe(0); expect(walk(along(0, 1.5), along(0, -1.5))).toBe(0);
      if (!p.door) for (const k of [-2.4, 2.4]) { expect(walk(along(k, -1.5), along(k, 1.5))).toBeGreaterThan(0.5); expect(walk(along(k, 1.8), along(k, -1.5))).toBeGreaterThan(0.5); }
    }
    // stěny kolizí leží přesně na kreslených lících
    const faces = hallFaces(hall).filter((f) => f.tone === 'wall');
    for (const [a, b] of hallOutline(hall)) for (const t of [0.02, 0.98]) {
      const c = mix(a, b, t), near = Math.min(...faces.map(({ p }) => { const [u, v] = p, dx = v[0] - u[0], dy = v[1] - u[1], l = Math.hypot(dx, dy) || 1, s = ((c[0] - u[0]) * dx + (c[1] - u[1]) * dy) / l; return s < -0.05 || s > l + 0.05 ? 9 : Math.abs((c[0] - u[0]) * dy - (c[1] - u[1]) * dx) / l; }));
      expect(near, `zeď ${a} – ${b}`).toBeLessThan(0.02);
    }
    // vnější líce pilířů: paprsek zvenku narazí na kreslenou zeď nejvýš 0,25 m od úsečky kolize
    for (const [a, b] of hallFronts(hall)) {
      const c = mix(a, b, 0.5), end = hall.ends.reduce((p, q) => (Math.hypot(p.at[0] - c[0], p.at[1] - c[1]) < Math.hypot(q.at[0] - c[0], q.at[1] - c[1]) ? p : q)), l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (Math.abs((b[0] - a[0]) * end.dir[0] + (b[1] - a[1]) * end.dir[1]) / l < 0.9) continue;
      const out = Math.sign((end.at[0] - centre[0]) * -end.dir[1] + (end.at[1] - centre[1]) * end.dir[0]), n: P2 = [-end.dir[1] * out, end.dir[0] * out];
      const from = world([c[0] + n[0] * 2, c[1] + n[1] * 2], 73.7), hit = cast(from, world([c[0], c[1]], 73.7).sub(from), [hull]);
      expect(Math.abs((hit?.distance ?? 9) - 2), `líc ${a} – ${b}`).toBeLessThan(0.25);
    }
    expect(ROOM.ceiling - Math.max(...hall.floor)).toBeGreaterThan(8);
  });
  it.each(LEVELS)('postranním vchodem je z I. nádvoří vidět na II. nádvoří (%s)', (_, list) => {
    for (const [p, q] of palaceHalls().flatMap((h) => h.doors)) for (const [s, e] of [[p, q], [q, p]]) for (const h of [0.5, 1.7, 2.8]) for (const k of [-0.45, 0, 0.45]) {
      const l = Math.hypot(e.at[0] - s.at[0], e.at[1] - s.at[1]), at = (b: P2, d: P2): P2 => [b[0] + d[0] * k * (d === e.dir ? -1 : 1), b[1] + d[1] * k * (d === e.dir ? -1 : 1)];
      const A = world(at(mix(s.at, e.at, -3 / l), s.dir), 72.2 + h), B = world(at(mix(s.at, e.at, 1 + 3 / l), e.dir), 72.2 + h), hit = cast(A, B.clone().sub(A), list, A.distanceTo(B));
      expect(hit && `${hit.object.name} ${hit.distance.toFixed(2)} m`, `${h} m nad dlažbou, ${k} m od osy`).toBeUndefined();
    }
  });
  it('svítidla prostory za branou svítí do obou řad vchodů', () => {
    const hall = palaceHalls().find((h) => h.doors.length)!, lights = castleHallLights(3367557);
    for (const [a, b] of hall.doors) for (const t of [0.27, 0.73]) {
      const [x, z] = toWorld(...mix(a.at, b.at, t)); expect(lights.reduce((sum, q) => sum + q.power * lampFalloff(Math.hypot(q.x - x, q.z - z), q.h), 0)).toBeGreaterThan(0.3);
    }
  });
  it('ostění za deskou Matyášovy brány má barvu jejího kamene', () => {
    const [p] = palaceHalls().flatMap((h) => h.ends.filter((e) => e.gate)), [x, z] = toWorld(...p.at);
    const strip = castleTriangles(3367557, false, [])!.filter((t) => t.color === GATE && Math.abs(t.n[1]) < 0.01 && [0, 3, 6].every((i) => Math.hypot(t.p[i] - x, t.p[i + 2] - z) < 4 && Math.abs((t.p[i] - x) * t.n[0] + (t.p[i + 2] - z) * t.n[2]) < 0.02));
    expect(strip.length).toBeGreaterThanOrEqual(18);
    expect(palaceHalls().flatMap((h) => h.ends).filter((e) => e.gate)).toHaveLength(1);
  });
  const azimuths = [120, 160, 200, 240, 260];
  inStages('do prostory za branou neproniká stínem slunce v koutech', azimuths.length, function* () {
    // stín vrhají líce odvrácené od slunce, paprsek ke slunci je potkává zepředu; posun podle normály a měkký okraj začátek paprsku odsunou, i pak musí narazit na zastínění
    const hall = palaceHalls().find((h) => h.doors.length)!, geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(castleTriangles(3367557, false, [])!.flatMap((t) => [...t.p]), 3));
    const hull = new THREE.Mesh(geo, new THREE.MeshBasicMaterial()), ray = new THREE.Raycaster(), centre = world(mix(hall.ends[0].at, hall.ends[1].at, 0.5), 76);
    const shaded = (from: THREE.Vector3, sun: THREE.Vector3): boolean => { ray.set(from, sun); return ray.intersectObject(hull).length > 0; };
    const walls = hallFaces(hall).filter((f) => f.tone === 'wall');
    let tried = 0; const leaks: string[] = [];
    for (const [i, az] of azimuths.entries()) {
      if (i) yield;
      const azimuth = az * Math.PI / 180;
      const suns = [30, 60].map((el) => {
        const e = el * Math.PI / 180;
        return new THREE.Vector3(Math.sin(azimuth) * Math.cos(e), Math.sin(e), -Math.cos(azimuth) * Math.cos(e));
      });
      for (const { p, toward } of walls) {
        const [a, b] = [p[0], p[1]], wide = Math.hypot(b[0] - a[0], b[1] - a[1]), top = Math.max(...p.map((q) => q[2])), pilaster = wide < 0.2;
        // boky pilastrů po celé výšce a pruh koncových zdí těsně pod stropem
        if (!pilaster && top !== ROOM.ceiling) continue;
        const A = world([a[0], a[1]], 0), B = world([b[0], b[1]], 0), n = new THREE.Vector3(B.z - A.z, 0, A.x - B.x).normalize(), c = world([toward[0], toward[1]], 0);
        if (n.dot(c.sub(A)) < 0) n.negate();
        for (const y of pilaster ? [75, 77, 79.5] : [top - 0.12, top - 0.04]) for (const k of [0.2, 0.5, 0.8]) for (const sun of suns) {
          const at = A.clone().lerp(B, k).setY(y); if (n.dot(sun) < 0.05 || at.distanceTo(centre) > 12 || !shaded(at.clone().addScaledVector(n, 0.01), sun)) continue;
          tried++; if (!shaded(at.clone().addScaledVector(n, 0.12).addScaledVector(sun, 0.12), sun)) leaks.push(`${at.toArray().map((q) => q.toFixed(1))} ${pilaster ? 'pilastr' : 'strop'}`);
        }
      }
    }
    expect(tried).toBeGreaterThan(200); expect(leaks).toEqual([]);
  });
  it('klenba má hladké normály k ose a u paty navazuje na stěnu', () => {
    for (const h of palaceHalls().filter((q) => !q.doors.length)) for (const fine of [false, true]) {
      const [[a, a1], [b]] = hallSides(h), l = Math.hypot(a1[0] - a[0], a1[1] - a[1]), side = [(a[1] - a1[1]) / l, (a1[0] - a[0]) / l], round = hallFaces(h, fine).filter((f) => f.n);
      expect(round.length, `cesta ${h.way}`).toBeGreaterThan(0);
      for (const { p, n } of round) p.forEach((q, i) => {
        const k = n![i], off = (q[0] - (a[0] + b[0]) / 2) * side[0] + (q[1] - (a[1] + b[1]) / 2) * side[1];
        expect(Math.hypot(...k)).toBeCloseTo(1, 6);
        // příčná složka míří od stěny k ose, svislá dolů
        expect((k[0] * side[0] + k[1] * side[1]) * off).toBeLessThan(1e-6); expect(k[2]).toBeLessThan(1e-6);
      });
    }
  });
  it('jemné pasy v Ultra zakryjí hranaté a stojí nejvýš 2 tisíce trojúhelníků na průjezd', () => {
    const rounds = castleRounds(3367557); expect(rounds).toHaveLength(8); expect(castleRounds(1)).toEqual([]);
    for (const r of rounds) expect(r.tris.length).toBeLessThanOrEqual(2000);
    console.log(`jemné pasy: ${rounds.map((r) => r.tris.length).join(', ')} trojúhelníků`);
    // tětiva hrubého pasu nesmí být blíž k ose než jemný líc
    expect((HALF - 0.12) * Math.cos(Math.PI / 16)).toBeGreaterThan(HALF - 0.15);
    // ani tětiva hrubé klenby hladkému plášti, na který pasy dosedají
    expect(HALF * Math.cos(Math.PI / 16)).toBeGreaterThan(HALF - 0.04);
    const index = new Uint16Array([0, 1, 2, 3, 4, 5]), near = new NearFacadeIndex([{ x: 0, y: 0, z: 0, start: 0, count: 3 }, { x: 0, y: 0, z: 0, start: 3, count: 3, ultra: true }], index), eye = { x: 0, y: 0, z: 0 };
    near.select(eye, 60, index); expect(near.count).toBe(3);
    near.select(eye, 60, index, true); expect(near.count).toBe(6);
    near.select(eye, 60, index); expect(near.count).toBe(3);
  });
  it('chodby stojí nejvýš 6 tisíc trojúhelníků', () => {
    const n = palaceHalls().reduce((sum, h) => sum + hallFaces(h).length * 2, 0); console.log(`chodby Hradu: ${n} trojúhelníků`); expect(n).toBeLessThan(6000);
  });
  it('sníh má masku dopadu a podlahu uvnitř budovy jako dva samostatné parametry', () => {
    const snow = (mask?: string, indoor?: string): { key: string; glsl: string } => {
      const mat = new THREE.MeshStandardMaterial(); applySnow(mat, 1, false, undefined, false, mask, indoor);
      const sh = { uniforms: {}, vertexShader: '', fragmentShader: '#include <common>\n#include <normal_fragment_maps>' };
      mat.onBeforeCompile(sh as unknown as THREE.WebGLProgramParametersWithUniforms, null!); return { key: mat.customProgramCacheKey(), glsl: sh.fragmentShader };
    };
    // oba jsou řetězce, záměnu by překladač typů neodhalil a shader domů by se nepřeložil
    expect(readFileSync('src/world/Buildings.ts', 'utf8')).toContain("applySnow(mat, 1, false, 'vFireWorldXZ', false, undefined, INDOOR_FLOOR)");
    const both = snow('vAwning', INDOOR_FLOOR); expect(both.glsl).toContain('* (vAwning)'); expect(both.glsl).toContain(`if ${INDOOR_FLOOR} snowLie = 0.0;`);
    expect(new Set([snow(), snow('vAwning'), snow(undefined, INDOOR_FLOOR), both].map((q) => q.key)).size).toBe(4);
  });
  it('boky pilastrů jsou ve vrcholech o 13 % tmavší než líc, v Ultra je shader vrátí', () => {
    const tris = castleTriangles(3367557, false, [])!.filter((t) => Math.abs(t.e[0] + 10) < 0.1 && Math.abs(t.e[1] + 2) < 0.1), lum = (c: string): number => { const { r, g, b } = new THREE.Color(c); return r + g + b; };
    const sides = tris.filter((t) => t.e[2] === PASSAGE_SIDE.mark);
    const room = hallFaces(palaceHalls().find((h) => h.doors.length)!); expect(room.filter((f) => f.side)).toHaveLength(2 * 3 * 2 * 2);
    expect(sides.length).toBeGreaterThan(100); expect(tris.some((t) => t.e[2] === 0)).toBe(true);
    for (const c of new Set(sides.map((t) => t.color))) expect([HALL_COLOR.wall, HALL_COLOR.plinth].some((q) => Math.abs(lum(c) / lum(q) - PASSAGE_SIDE.tone) < 0.01), c).toBe(true);
    expect(passagePlaster('l')).toContain(`/= ${PASSAGE_SIDE.tone};`);
    // jemné pasy v Ultra značku nemají, tón se jim neodečítá
    for (const r of castleRounds(3367557)) expect(r.tris.every((t) => t.e[2] === 0)).toBe(true);
  });
  it('denní světlo ve střední slábne od ústí dovnitř, značka omítky drží podmínku shaderu a v noci se nic nemění', () => {
    const inside = new Function('vFac', 'abs', `return ${passageGLSL(PASSAGE_PLASTER)};`) as (f: { x: number; y: number; z: number }, abs: typeof Math.abs) => boolean;
    const tris = castleTriangles(3367557, false, [])!, corners = tris.flatMap((t) => [0, 1, 2].map((i) => t.e.slice(i * 4, i * 4 + 4))).filter(([x, , , rise]) => x < -9 && x > -10.5 && rise > 0.5).filter(([, y]) => y > -2.5);
    expect(corners.length).toBeGreaterThan(3000);
    for (const [x, y, z] of corners) expect(inside({ x, y, z }, Math.abs), `${x} ${y} ${z}`).toBe(true);
    for (const h of palaceHalls()) {
      const [a, b] = h.ends.map((e) => e.at), l = Math.hypot(b[0] - a[0], b[1] - a[1]), at = (t: number): number => passageDaylight(t * l, (1 - t) * l), run = [0, 0.1, 0.2, 0.3, 0.4, 0.5].map(at);
      for (let i = 1; i < run.length; i++) expect(run[i], `cesta ${h.way}`).toBeLessThan(run[i - 1]);
      expect(run[0]).toBeGreaterThan(1.2); expect(run[5] / run[0]).toBeLessThan(0.8); expect(run[5]).toBeLessThan(1); expect(run[5]).toBeGreaterThan(0.65); expect(at(0.9)).toBeCloseTo(at(0.1), 6);
      // vzdálenosti ve značce dají dohromady délku chodby
      const [x, z] = toWorld(...mix(a, b, 0.5)), near = tris.filter((t) => t.e[0] > -10.1 && t.e[0] < -9.9 && t.e[1] > -2.1 && t.e[1] < -1.9 && Math.hypot(t.p[0] - x, t.p[2] - z) < l * 0.7 && Math.abs((t.e[0] + t.e[1] + 12) / DAY_CODE - l) < 0.01);
      expect(near.length, `cesta ${h.way}`).toBeGreaterThan(20);
    }
    expect(passageDayGLSL).toContain('day = mix(day, 1.0, uNight);');
    // šum proti pruhům je před přechodem do noci, noc tak zůstane beze změny
    expect(passageDayGLSL.indexOf('gl_FragCoord')).toBeGreaterThan(0); expect(passageDayGLSL.indexOf('gl_FragCoord')).toBeLessThan(passageDayGLSL.indexOf('uNight'));
    const source = readFileSync('src/world/Buildings.ts', 'utf8'); expect(source).toContain("(ultra ? '' : passageDayGLSL)");
  });
  it('deska Matyášovy brány zastaví let i nad průchodem, pod obloukem je volno', () => {
    const { collision } = palace((x, z) => sampleHeight(terrain, x, z)), hall = palaceHalls().find((h) => h.doors.length)!, gate = hall.ends.find((p) => p.gate)!, c = mix(hall.ends[0].at, hall.ends[1].at, 0.5);
    expect(castleGateSlab(1)).toEqual([]);
    const out = Math.sign((gate.at[0] - c[0]) * -gate.dir[1] + (gate.at[1] - c[1]) * gate.dir[0]), at = (s: number, d: number): [number, number] => toWorld(gate.at[0] + gate.dir[0] * s - gate.dir[1] * out * d, gate.at[1] + gate.dir[1] * s + gate.dir[0] * out * d);
    const free = (s: number, y: number): number => collision.rayDistance(...at(s, 3), ...at(s, 0.2), y);
    // paprsek z I. nádvoří kolmo na bránu: 3 m před průčelím, líc desky stojí 0,4 m před ním
    for (const s of [-6, -2.5, 2.5, 6]) for (const y of [73.5, 76, 79, 82]) expect(free(s, y), `${s} m, výška ${y}`).toBeCloseTo(2.6, 1);
    for (const s of [0, 1]) { expect(free(s, 73.5)).toBeCloseTo(2.8, 1); expect(free(s, gate.crown - 0.3)).toBeCloseTo(2.8, 1); expect(free(s, gate.crown + 0.5)).toBeCloseTo(2.6, 1); }
  });
});
