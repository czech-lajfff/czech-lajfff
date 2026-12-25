// Koše a kontejnery na svahu: hledání rovného místa a chování předmětů v enginu.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { FURN_KINDS } from '../../src/data/worldCodec.mjs';
import type { AreaRec, RoadRec } from '../../src/data/types';
import { furnitureBase, plinthColor, plinthMesh, postMesh } from '../../src/city/furnitureBase';
import { alignContainers, levelFurniture, plinthGround } from '../../src/city/furnitureFoot';
import { walkLift } from '../../src/city/walkLift';
import { PROP_SPECS, type PropKind } from '../../src/physics/propLogic';
import { TramClearance } from '../../src/transit/tramClearance';
import { GROUND_COLOR } from '../../src/world/groundPaint';
import { GROUND_SURFACE_COLORS } from '../../src/world/groundSurface';
import { LEVEL_REACH, MAX_TILT, isLevel, levelSpot, tiltAt } from '../../src/world/levelSpot';

const slope = (deg: number) => { const k = Math.tan((deg * Math.PI) / 180); return (x: number) => -x * k; };
const on = (h: (x: number) => number) => (x: number, z: number) => isLevel(h, x, z, 0.6);
/** svah 30° s rovinou od x = 2 */
const ledge = (x: number) => (x < 2 ? (2 - x) * 0.577 : 0);

const K = (k: string) => FURN_KINDS.indexOf(k as never), tram = new TramClearance([]), water = () => false;

describe('rovné místo', () => {
  it('na mírném svahu nechá předmět, na prudkém bez roviny místo nenajde', () => {
    expect(tiltAt(slope(10), 5, 5, 0.6)).toBeCloseTo(Math.tan(Math.PI / 18), 5);
    expect(levelSpot(on(slope(10)), 5, 5, () => false)).toEqual({ x: 5, z: 5 });
    expect(levelSpot(on(slope(30)), 5, 5, () => true)).toBeNull();
  });
  it('najde rovinu poblíž a drží se zákazu', () => {
    const p = levelSpot(on(ledge), 0, 0, () => true)!;
    expect(tiltAt(ledge, p.x, p.z, 0.6)).toBeLessThanOrEqual(MAX_TILT);
    expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(LEVEL_REACH);
    expect(levelSpot(on(ledge), 0, 0, (x) => x < 1)).toBeNull();
  });
});

describe('koše a kontejnery z OSM', () => {
  it('na rovině se pole nemění, ze svahu koš ustoupí a lavička zůstane', () => {
    const furn = Float32Array.from([0, 0, K('waste_basket'), 0, 0, 5, K('bench'), 0]);
    expect(levelFurniture({ furn, roads: [] }, tram, { height: () => 0, water })).toBe(furn);
    const out = levelFurniture({ furn, roads: [] }, tram, { height: ledge, water })!;
    expect(out[0]).toBeGreaterThan(1.5); expect([...out.slice(4)]).toEqual([0, 5, K('bench'), 0]);
  });
  it('neustoupí do vozovky, do vody ani na jiný kus; bez místa se na 30° vynechá', () => {
    const furn = Float32Array.from([0, 0, K('waste_basket'), 0]), road = { id: 1, t: 'residential', w: 8, p: Float32Array.from([5, -50, 5, 50]) } as RoadRec;
    expect(levelFurniture({ furn, roads: [road] }, tram, { height: ledge, water })).toHaveLength(0);
    expect(levelFurniture({ furn, roads: [] }, tram, { height: ledge, water: (x) => x > 1 })).toHaveLength(0);
    // na 20° zůstane skutečný koš na svém místě
    expect(levelFurniture({ furn, roads: [] }, tram, { height: slope(20), water })).toBe(furn);
    const two = Float32Array.from([0, 0, K('waste_basket'), 0, 0.2, 0, K('waste_basket'), 0]);
    const out = levelFurniture({ furn: two, roads: [] }, tram, { height: ledge, water })!;
    expect(out).toHaveLength(8); expect(Math.hypot(out[0] - out[4], out[1] - out[5])).toBeGreaterThan(0.8);
  });
});

describe('pata na svahu', () => {
  const height = slope(20);
  it('na rovině se výška nemění a podesta není', () => {
    for (const kind of ['waste_basket', 'recycling', 'bench'] as const) expect(furnitureBase(kind, 1, 2, 0.4, () => 7)).toEqual({ y: 7, low: 7, plinth: 0 });
  });
  it('patka koše je celá v zemi při každém natočení', () => {
    for (let h = 0; h < 6.3; h += 0.3) {
      const { y } = furnitureBase('waste_basket', 3, 1, h, height);
      for (const u of [-0.08, 0.08]) for (const v of [-0.39, -0.23]) expect(y).toBeLessThanOrEqual(height(3 + u * Math.cos(h) + v * Math.sin(h)) + 1e-9);
    }
  });
  it('kontejnery stojí na podestě, která nikde nevisí a vyčnívá nejvýš 0,5 m', () => {
    let sunk = 0;
    for (let h = 0; h < 6.3; h += 0.3) {
      const { y, low, plinth } = furnitureBase('recycling', 3, 1, h, height), m = plinthMesh(plinth, '#a29c93');
      expect(y - low).toBeLessThanOrEqual(0.5 + 1e-9);
      for (let v = 0; v < m.pos.length; v += 3) {
        const g = height(3 + m.pos[v] * Math.cos(h) + m.pos[v + 2] * Math.sin(h));
        if (m.pos[v + 1] < -0.01) expect(y + m.pos[v + 1]).toBeLessThan(g); else sunk = Math.max(sunk, g - y);
      }
      expect(m.verts).toBe(54);
    }
    expect(sunk).toBeGreaterThan(0.5); // na 20° je napříč vrstevnicí zadní roh v zemi
  });
  it('trojúhelníky podesty míří ven', () => {
    const { pos, nrm } = plinthMesh(0.4, '#a29c93'), at = (a: Float32Array, i: number) => new THREE.Vector3().fromArray(a, i * 3);
    for (let i = 0; i < pos.length / 3; i += 3) {
      const a = at(pos, i), n = at(pos, i + 1).sub(a).cross(at(pos, i + 2).sub(a));
      expect(n.normalize().distanceTo(at(nrm, i))).toBeLessThan(1e-6);
    }
  });
  it('kontejnery na prudkém svahu se pootočí k vrstevnici, na mírném ne a vedle překážky také ne', () => {
    const furn = Float32Array.from([0, 0, K('recycling'), 0]);
    const out = levelFurniture({ furn, roads: [] }, tram, { height, water })!, rise = (h: number) => { const g = plinthGround(0, 0, h, height); return g.top - g.low; };
    expect(out).toHaveLength(4); expect(out[3]).not.toBe(0); expect(rise(out[3])).toBeLessThan(rise(0) - 0.3);
    expect(levelFurniture({ furn, roads: [] }, tram, { height: slope(8), water })).toBe(furn);
    const blocked = Float32Array.from([...furn, 0, 1.5, K('bench'), 0]);
    expect(levelFurniture({ furn: blocked, roads: [] }, tram, { height, water })![3]).toBe(0);
  });
  it('na chodníku stojí kontejnery na jeho povrchu, podesta sahá až do terénu', () => {
    const roads = [{ id: 1, t: 'residential', w: 6, p: Float32Array.from([-20, 0, 20, 0]) }] as unknown as RoadRec[], lift = (x: number, z: number) => walkLift(roads, x, z);
    expect([0, 3.5, 5.5].map((z) => lift(0, z) > 0.1)).toEqual([false, true, false]);
    const { y, low, plinth } = furnitureBase('recycling', 0, 4, 0, () => 7, lift);
    expect(furnitureBase('recycling', 0, 4, 0, () => 7, lift).hidden).toBe(true);
    expect(furnitureBase('recycling', 0, 4.8, 0, () => 7, lift).hidden).toBe(false);
    expect(y).toBeCloseTo(7 + lift(0, 4), 5); expect(low).toBe(7); expect(plinth).toBeGreaterThan(y - low);
    expect(plinthColor([], roads, 0, 4)).toBe('#a29c93');
  });
  it('mírný sklon je bez podesty a nic nevisí, koš na chodníku stojí na jeho povrchu', () => {
    const { y, low, plinth } = furnitureBase('recycling', 0, 0, 0, slope(1.8));
    expect(plinth).toBe(0); expect(y).toBe(low);
    expect(furnitureBase('waste_basket', 0, 0, 0, () => 7, () => 0.17)).toEqual({ y: 7.17, low: 7, plinth: 0.3 });
    expect(postMesh(0.3).pos.length).toBe(108);
  });
  it('kontejnery přes okraj chodníku se posunou celou řadou celé na něj nebo za něj', () => {
    const roads = [{ id: 1, t: 'residential', w: 6, p: Float32Array.from([-40, 0, 40, 0]) }] as unknown as RoadRec[], R = K('recycling');
    const align = (z: number, buildings: { p: Float32Array }[] = [], more: number[] = []) => alignContainers({ furn: Float32Array.from([0, z, R, 0, ...more]), roads, buildings: buildings as never }, tram, water)!;
    expect(align(4)[1]).toBe(4); expect(align(7)[1]).toBe(7); // celé na chodníku (3 až 4,9 m od osy), celé mimo
    expect(align(4.6)[1]).toBeCloseTo(4.4, 1); expect(Math.abs(align(5.2)[1] - 5.45)).toBeLessThan(0.06);
    const row = align(4.6, [], [4.5, 4.6, R, 0]);
    expect(row[1]).toBeCloseTo(4.4, 1); expect(row[5]).toBe(row[1]);
    // dům hned za chodníkem: za něj posun nejde a na chodníku by se průchod zúžil
    const wall = [{ p: Float32Array.from([-30, 5.7, 30, 5.7, 30, 20, -30, 20]) }];
    expect(align(4.9, wall)[1]).toBeCloseTo(4.9, 5);
  });
  it('podesta má barvu povrchu, na zeleni je z betonu', () => {
    const p = Float32Array.from([-9, -9, 9, -9, 9, 9, -9, 9]), area = (k: string, surface?: string) => ({ id: 1, k, p, surface }) as unknown as AreaRec;
    expect(plinthColor([], [], 0, 0)).toBe(GROUND_COLOR);
    expect(plinthColor([area('plaza', 'sett')], [], 0, 0)).toBe(GROUND_SURFACE_COLORS.sett);
    expect(plinthColor([area('plaza', 'sett'), area('grass')], [], 0, 0)).toBe('#96938b');
    expect(plinthColor([area('parking')], [], 20, 0)).toBe(GROUND_COLOR);
  });
});

describe('předměty na svahu v enginu', () => {
  beforeAll(() => RAPIER.init());
  /** o kolik se předmět za 11 s posune (m) a nakloní (°) */
  const run = (kind: PropKind, deg: number, turn: number) => {
    const w = new RAPIER.World({ x: 0, y: -9.81, z: 0 }), n = 65, h = new Float32Array(n * n), y = slope(deg);
    for (let ix = 0; ix < n; ix++) for (let iz = 0; iz < n; iz++) h[iz + ix * n] = y(ix - 32);
    w.createCollider(RAPIER.ColliderDesc.heightfield(n - 1, n - 1, h, { x: 64, y: 1, z: 64 }).setFriction(0.8), w.createRigidBody(RAPIER.RigidBodyDesc.fixed()));
    const { half: [hx, hy, hz], shape, mass } = PROP_SPECS[kind];
    const body = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0.3, y(0.3) + hy, 0.3)
      .setRotation({ x: 0, y: Math.sin(turn / 2), z: 0, w: Math.cos(turn / 2) }).setLinearDamping(0.2).setAngularDamping(1.2).setSleeping(true));
    w.createCollider((shape === 'cylinder' ? RAPIER.ColliderDesc.cylinder(hy, hx) : RAPIER.ColliderDesc.cuboid(hx, hy, hz)).setMass(mass).setFriction(0.7).setRestitution(0.15), body);
    for (let i = 0; i < 660; i++) w.step();
    const t = body.translation(), q = body.rotation(), up = 1 - 2 * (q.x * q.x + q.z * q.z);
    w.free();
    return { moved: Math.hypot(t.x - 0.3, t.z - 0.3), tilt: (Math.acos(Math.min(1, up)) * 180) / Math.PI };
  };
  it('do povoleného sklonu zůstanou stát, koš na 30° se skutálí', () => {
    const max = (Math.atan(MAX_TILT) * 180) / Math.PI;
    for (const kind of ['bin', 'bench', 'cart'] as const) for (const turn of [0, 0.7, 1.57]) {
      const r = run(kind, max, turn);
      expect(r.tilt, kind).toBeLessThan(max + 2); expect(r.moved, kind).toBeLessThan(0.6);
    }
    const r = run('bin', 30, 0);
    expect(r.tilt).toBeGreaterThan(90); expect(r.moved).toBeGreaterThan(2);
  });
});
