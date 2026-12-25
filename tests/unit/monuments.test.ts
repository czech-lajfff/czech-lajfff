// Pomníky (F5 B4, #59): socha sv. Václava místo OSM částí podstavce a jezdce, pomník mistra Jana Husa podle OSM uzlu
// sochy; modely z primitiv a postav generátoru lidí (C1a), tři úrovně detailu, kolize podstavce.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { decodeTile, decodeLod, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import type { BuildingRec } from '../../src/data/types';
import { GATE } from '../../src/world/castle/courtyardModels';
import { TOWERS, isHiddenBuilding, inHusMonument, HUS_FOOTPRINT } from '../../src/world/landmarkRules';
import { TOWER_MODELS, TowerKit } from '../../src/world/towerModels';
import { CHARLES4, HUS, WENCESLAS, ellipseRing, figureGeometry, handOf, statuePose } from '../../src/world/monumentModels';
import { toLocal } from '../../src/geo/proj';
import { TRI_CAP } from '../../src/people/figure';
import { LANDMARKS } from '../../src/data/landmarks';

const dir = new URL('../../public/data/', import.meta.url);
const buf = (f: string) => readFileSync(new URL(f, dir));
const near = (x: number, z: number, r: number): BuildingRec[] => {
  const out: BuildingRec[] = [];
  for (let tz = Math.floor((z - r) / TILE_SIZE); tz <= Math.floor((z + r) / TILE_SIZE); tz++)
    for (let tx = Math.floor((x - r) / TILE_SIZE); tx <= Math.floor((x + r) / TILE_SIZE); tx++)
      for (const b of decodeTile(buf(`world/${tileFile(tx, tz)}`)).buildings) if (Math.hypot(b.p[0] - x, b.p[1] - z) < r) out.push(b);
  return out;
};
const build = (key: string, lod: number) => {
  const k = new TowerKit();
  k.lod = lod;
  TOWER_MODELS[key](k);
  let tris = 0;
  const box = new THREE.Box3();
  k.group.updateMatrixWorld(true);
  k.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
    box.expandByObject(m);
  });
  return { k, tris, box };
};
/** bod rámce (u, v) ve světě */
const world = (key: string, u: number, v: number): [number, number] => {
  const t = TOWERS.find((x) => x.key === key)!;
  const c = Math.cos(t.a), s = Math.sin(t.a);
  return [t.c[0] + u * c - v * s, t.c[1] + u * s + v * c];
};

describe('pomníky (F5 B4)', () => {
  it('socha sv. Václava: jediný pomník, OSM podstavec a jezdec skryté, rámec čelem k SZ', () => {
    const named = TOWERS.filter((t) => t.name === 'Pomník svatého Václava');
    expect(named.length).toBe(1);
    const t = named[0];
    const parts = near(t.c[0], t.c[1], 30).filter((b) => b.name === 'Pomník svatého Václava');
    expect(parts.map((b) => b.id).sort()).toEqual([172997075, 462522672, 462522674]);
    expect(parts.every((b) => isHiddenBuilding(b))).toBe(true);
    // osa +x míří k SZ (OSM direction 315° = sever −z, západ −x)
    expect(Math.cos(t.a)).toBeLessThan(-0.6);
    expect(Math.sin(t.a)).toBeLessThan(-0.6);
    // OSM uzel jezdce 4785809411 leží na podstavci, patroni v rozích (Ludmila vlevo vpředu = +x, +z)
    const [x, z] = toLocal(50.0797809, 14.4297217);
    expect(Math.hypot(x - t.c[0], z - t.c[1])).toBeLessThan(1.5);
    const [lx, lz] = world('wenceslas', 3.27, 1.24), ludmila = toLocal(50.0798081, 14.4297086);
    expect(Math.hypot(lx - ludmila[0], lz - ludmila[1])).toBeLessThan(0.2);
    // LOD bloky: podstavec a jezdec pod prahem chybí, zbytek obrysu plošiny (od #100) je v LOD a skrytý
    const lodParts = decodeLod(buf('world/lod.bin')).tiles.flatMap((tt) => tt.buildings).filter((b) => t.ids.includes(b.id));
    expect(lodParts.every((b) => isHiddenBuilding(b))).toBe(true);
    // místo pomníku v katalogu fotopasu u sochy
    const lm = LANDMARKS.find((l) => l.id === 'vaclavak')!;
    const [mx, mz] = toLocal(lm.lat, lm.lon);
    expect(Math.hypot(mx - t.c[0], mz - t.c[1])).toBeLessThan(4);
  });

  it('socha sv. Václava: jezdec 5,5 m nad podstavcem, kopí do 7,2 m, kolize plošiny, úrovně detailu', () => {
    const v = build('wenceslas', 0);
    expect(v.box.max.y).toBeGreaterThan(WENCESLAS.pedestal + 7.1);
    expect(v.box.max.y).toBeLessThan(WENCESLAS.pedestal + 7.4);
    // plošina podle OSM obrysu 172997075
    expect(v.box.min.x).toBeCloseTo(-5.74, 1);
    expect(v.box.max.x).toBeCloseTo(5.37, 1);
    expect(v.k.walls.length).toBe(1);
    expect(v.k.walls[0].top).toBeGreaterThanOrEqual(10);
    // jezdec sedí na koni: pravá ruka s kopím před tělem nad hřbetem (kůň 2 × 1,72 m nad podstavcem)
    const tris = [0, 1, 2].map((l) => build('wenceslas', l).tris);
    console.log('wenceslas trojúhelníky', tris.join(' / '));
    expect(tris[0]).toBeLessThan(6500);
    expect(tris[1]).toBeLessThan(tris[0] * 0.4);
    expect(tris[2]).toBeLessThan(tris[1]);
  });

  it('kašna se sv. Jiřím: obruba kolem hladiny z OSM, socha na podstavci', () => {
    const t = TOWERS.find((x) => x.key === 'svJiri')!, c = Math.cos(t.a), s = Math.sin(t.a);
    const world = (p: number[]) => Array.from({ length: p.length / 2 }, (_, i) => [t.c[0] + p[i * 2] * c - p[i * 2 + 1] * s, t.c[1] + p[i * 2] * s + p[i * 2 + 1] * c]);
    const { k, tris, box } = build('svJiri', 0);
    // hladina 317356456 (base.bin) leží celá uvnitř obruby a její rohy jsou nejvýš 60 cm od rohů obruby
    const rim = world(k.walls[0].p);
    for (const [x, z] of [[-1496.8, -315.7], [-1494.5, -313.7], [-1496.5, -311.4], [-1498.8, -313.3]]) {
      expect(Math.min(...rim.map(([u, v]) => Math.hypot(u - x, v - z)))).toBeLessThan(0.6);
      expect(Math.hypot(x - t.c[0], z - t.c[1])).toBeLessThan(Math.hypot(rim[0][0] - t.c[0], rim[0][1] - t.c[1]));
    }
    expect(box.max.y).toBeGreaterThan(4.8);
    expect(box.max.y).toBeLessThan(6);
    expect(tris).toBeLessThan(3000);
    expect(build('svJiri', 1).tris).toBeLessThan(tris * 0.4);
    expect(build('svJiri', 2).tris).toBeLessThan(build('svJiri', 1).tris);
  });

  it('II. nádvoří Hradu: Kohlova kašna zakrývá hladinu z OSM, studna a sochy kaple mají skutečnou velikost', () => {
    const { k, tris, box } = build('kohlFountain', 0), rim = k.walls[0].p;
    for (let i = 0; i < rim.length; i += 2) { const r = Math.hypot(rim[i], rim[i + 1]); expect(r).toBeGreaterThan(3.6); expect(r).toBeLessThan(4.1); }
    expect(box.max.y).toBeCloseTo(8.1, 1);
    expect(box.max.x).toBeLessThan(5.7);
    expect(tris).toBeLessThan(9000);
    expect(build('kohlFountain', 1).tris).toBeLessThan(tris * 0.4);
    expect(build('kohlFountain', 2).tris).toBeLessThan(500);
    const well = build('castleWell', 0);
    expect(well.box.max.y).toBeCloseTo(5.6, 0);
    expect(well.tris).toBeLessThan(2500);
    expect(build('castleWell', 2).tris).toBeLessThan(400);
    const saints = build('holyCrossSaints', 0);
    expect(saints.box.min.y).toBeGreaterThan(6.4);
    expect(saints.box.max.y).toBeLessThan(9.8);
  });

  it('vstup do I. nádvoří Hradu: brána je průchozí, pilíře, mříže a stožáry ne, střední kvalita do 2 500 trojúhelníků', () => {
    const { k, tris, box } = build('courtyardGate', 0), [cu, cv] = GATE.c;
    console.info(`vstup I. nádvoří: ${[0, 1, 2].map((l) => build('courtyardGate', l).tris).join(' / ')} trojúhelníků`);
    expect(tris).toBeLessThan(2500); expect(build('courtyardGate', 1).tris).toBeLessThan(tris * 0.6); expect(build('courtyardGate', 2).tris).toBeLessThan(400);
    expect(box.max.y).toBeCloseTo(97 - GATE.datum, 1);
    // nejkratší vzdálenost kolizních stěn od úsečky (u0, v0) → (u1, v1)
    const clear = (a: readonly number[], b: readonly number[]) => {
      let d = Infinity;
      for (const { p } of k.walls) for (let i = 0; i < p.length; i += 2) for (let s = 0; s <= 20; s++) for (let t = 0; t <= 40; t++) {
        const j = (i + 2) % p.length, x = p[i] + (p[j] - p[i]) * s / 20, z = p[i + 1] + (p[j + 1] - p[i + 1]) * s / 20;
        d = Math.min(d, Math.hypot(a[0] + (b[0] - a[0]) * t / 40 - cu - x, a[1] + (b[1] - a[1]) * t / 40 - cv - z));
      }
      return d;
    };
    GATE.spans.forEach((kind, i) => {
      const [a, b] = [GATE.piers[i].p, GATE.piers[i + 1].p], u = (a[0] + b[0]) / 2, v = (a[1] + b[1]) / 2, l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / l * 5, (b[0] - a[0]) / l * 5];
      const gap = clear([u - n[0], v - n[1]], [u + n[0], v + n[1]]);
      if (kind === 'mriz') expect(gap, `pole ${i}`).toBeLessThan(0.2); else expect(gap, `pole ${i}`).toBeGreaterThan(kind === 'brana' ? 1.5 : 0.5);
    });
    // pěšina 26936954 z OSM vede středem brány, stožáry stojí stranou
    for (const p of GATE.piers) expect(clear([p.p[0] - 3, p.p[1]], [p.p[0] + 3, p.p[1]])).toBeLessThan(0.25);
    for (const p of GATE.poles) expect(clear([p[0] - 2, p[1]], [p[0] + 2, p[1]])).toBeLessThan(0.1);
  });

  it('pomník Jana Husa: poloha podle OSM uzlu, osa ke schodům, výška 8 m, kolize podstavce', () => {
    const t = TOWERS.find((x) => x.key === 'hus')!;
    expect(t.ids).toEqual([]);
    expect(t.onGround).toBe(true);
    const node = toLocal(50.0877261, 14.421125);
    expect(Math.hypot(node[0] - t.c[0], node[1] - t.c[1])).toBeLessThan(0.1);
    // schody za pomníkem (OSM 405440205) leží na ose z rámce za podstavcem (v < 0)
    for (const [la, lo] of [[50.0878164, 14.4210805], [50.0877926, 14.4210931]]) {
      const [sx, sz] = toLocal(la, lo);
      const dx = sx - t.c[0], dz = sz - t.c[1];
      const u = dx * Math.cos(t.a) + dz * Math.sin(t.a), v = -dx * Math.sin(t.a) + dz * Math.cos(t.a);
      expect(Math.abs(u)).toBeLessThan(0.5);
      expect(v).toBeLessThan(-3.5);
    }
    // pamětní desky na západní straně soklu (OSM uzel 13471013306) leží na okraji podstavce
    const [px, pz] = toLocal(50.087726, 14.420995);
    expect(inHusMonument(px, pz, 0)).toBe(true);
    expect(inHusMonument(px, pz, -4)).toBe(false);
    const h = build('hus', 0);
    expect(h.box.max.y).toBeCloseTo(HUS.top, 0);
    // obrys: obruba záhonu po obvodu zahrady (HUS_GARDEN do x 14,4 a z 14,7), podstavec uvnitř
    expect(h.box.max.x).toBeGreaterThan(HUS_FOOTPRINT.rx);
    expect(h.box.max.x).toBeLessThan(15);
    expect(h.box.max.z).toBeGreaterThan(14);
    expect(h.box.max.z).toBeLessThan(15.2);
    expect(h.k.walls[0].p).toEqual(ellipseRing(HUS.rx, HUS.rz, 20));
    // místo v katalogu fotopasu a stánky trhu mimo podstavec
    const lm = LANDMARKS.find((l) => l.id === 'hus')!;
    const [mx, mz] = toLocal(lm.lat, lm.lon);
    expect(Math.hypot(mx - t.c[0], mz - t.c[1])).toBeLessThan(2);
    expect(inHusMonument(t.c[0], t.c[1])).toBe(true);
    expect(inHusMonument(t.c[0] + 20, t.c[1])).toBe(false);
  });

  it('pomník Jana Husa: rozpočet trojúhelníků (rezerva Staroměstského nám.) a úrovně detailu', () => {
    const tris = [0, 1, 2].map((l) => build('hus', l).tris);
    console.log('hus trojúhelníky', tris.join(' / '));
    expect(tris[0]).toBeLessThan(6000);
    expect(tris[1]).toBeLessThan(tris[0] * 0.4);
    expect(tris[2]).toBeLessThan(tris[1]);
  });

  it('pomník Karla IV.: poloha podle OSM uzlu, čelem k mostu, výška ~9 m, mříž s kolizí, rozpočet', () => {
    const t = TOWERS.find((x) => x.key === 'charles4')!;
    expect(t.ids).toEqual([]);
    expect(t.onGround).toBe(true);
    const node = toLocal(50.0863032, 14.4139028);
    expect(Math.hypot(node[0] - t.c[0], node[1] - t.c[1])).toBeLessThan(0.1);
    // +x rámce míří k Staroměstské mostecké věži (západ)
    const tower = TOWERS.find((x) => x.key === 'oldTownBridge')!;
    const dx = tower.c[0] - t.c[0], dz = tower.c[1] - t.c[1];
    expect((dx * Math.cos(t.a) + dz * Math.sin(t.a)) / Math.hypot(dx, dz)).toBeGreaterThan(0.6);
    // žádná budova z OSM v místě pomníku (model nic nenahrazuje, mříž nezasahuje do domů)
    expect(near(t.c[0], t.c[1], 12).filter((b) => Math.hypot(b.p[0] - t.c[0], b.p[1] - t.c[1]) < CHARLES4.fence / 2)).toEqual([]);
    const m = build('charles4', 0);
    expect(m.box.max.y).toBeGreaterThan(CHARLES4.plinth + CHARLES4.statue - 0.4);
    expect(m.box.max.y).toBeLessThan(CHARLES4.plinth + CHARLES4.statue + 0.6);
    expect(m.box.max.x).toBeLessThanOrEqual(CHARLES4.fence / 2 + 0.07);
    expect(m.k.walls[0].p).toEqual([-3.2, -3.2, 3.2, -3.2, 3.2, 3.2, -3.2, 3.2]);
    const tris = [0, 1, 2].map((l) => build('charles4', l).tris);
    console.log('charles4 trojúhelníky', tris.join(' / '));
    expect(tris[0]).toBeLessThan(6000);
    expect(tris[1]).toBeLessThan(tris[0] * 0.6);
    expect(tris[2]).toBeLessThan(tris[1]);
  });

  it('postavy soch ze statické pózy generátoru lidí: strop trojúhelníků, ruka podle pózy', () => {
    // muž v kabátě (archetyp 2: man/coat), paže vpřed a vzhůru
    const pose = statuePose({ ra: [-1.4, -0.4] });
    const fig = { arch: 2, pose, s: 2, x: 0, y: 0, z: 0 };
    for (const level of [0, 1, 2, 3] as const) {
      const g = figureGeometry(fig, level);
      expect((g.index!.count) / 3).toBeLessThanOrEqual(TRI_CAP[level]);
      expect(g.attributes.aRig).toBeUndefined();
    }
    const raised = handOf(fig, -1), hanging = handOf({ ...fig, pose: statuePose({}) }, -1);
    // zvednutá pravá ruka je vpředu (+z) a výš než visící; pravá strana postavy je −x
    expect(raised.z).toBeGreaterThan(hanging.z + 1);
    expect(raised.y).toBeGreaterThan(hanging.y + 1);
    expect(hanging.x).toBeLessThan(0);
    // jezdec obkročí koně: stehna roztažená do stran
    const sit = { ...fig, pose: statuePose({ ll: [-1, 1], rl: [-1, 1] }) };
    /** nejširší místo nohou pod rukama (y < 1,4 m při měřítku 2) */
    const legSpan = (g: THREE.BufferGeometry) => {
      const p = g.attributes.position;
      let w = 0;
      for (let i = 0; i < p.count; i++) if (p.getY(i) < 1.4) w = Math.max(w, Math.abs(p.getX(i)));
      return w;
    };
    expect(legSpan(figureGeometry({ ...sit, straddle: 0.27 }, 1))).toBeGreaterThan(legSpan(figureGeometry(sit, 1)) + 0.4);
  });
});
