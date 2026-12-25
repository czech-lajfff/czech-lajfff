import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LANDMARKS } from '../../src/data/landmarks';
import { decodeTile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';
import { loadedSpot } from '../../src/interiors/interiorExit';
import { canReachTower } from '../../src/activities/placesDoor';
import { Collision } from '../../src/world/Collision';
import { LandmarkBatches } from '../../src/world/Landmarks';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import {
  getPetrinWinGlow, PETRIN_ANGLE, PETRIN_BASE_RADIUS, PETRIN_CABIN_RADIUS, PETRIN_CABIN_ROOF_Y, PETRIN_CABIN_Y, PETRIN_CROWN_Y,
  PETRIN_GALLERY_Y, PETRIN_LAT, PETRIN_LON, PETRIN_PLINTH_R, PETRIN_SHAFT_R, PETRIN_TOTAL_HEIGHT, PETRIN_VIEWPOINT_R,
  petrinCollision, petrinLegRadius, petrinTower, setPetrinNightState, syncPetrinAtlas,
} from '../../src/world/petrinTower';

function meshTris(m: THREE.Mesh): number {
  const g = m.geometry;
  return g.index ? g.index.count / 3 : g.attributes.position.count / 3;
}

function stats(obj: THREE.Object3D) {
  let tris = 0;
  let bad = 0;
  let extraDraw = 0;
  const box = new THREE.Box3();
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (!mat.isMeshStandardMaterial || mat.map || mat.transparent || mat.emissive.getHex() !== 0 || mat.vertexColors) extraDraw++;
    tris += meshTris(m);
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (!Number.isFinite(x + y + z)) bad++;
      box.expandByPoint(new THREE.Vector3(x, y, z));
    }
  });
  return { tris, bad, extraDraw, box };
}

function takeAtlas(root: THREE.Object3D): THREE.Mesh | null {
  let found: THREE.Mesh | null = null;
  root.traverse((o) => { if (!found && (o as THREE.Mesh).isMesh && o.userData.petrinLattice) found = o as THREE.Mesh; });
  return found;
}

describe('Petřínská rozhledna', () => {
  it('drží rozpočet trojúhelníků, nejvýš 1 draw call navíc zblízka (0 v LOD2) a platnou geometrii', () => {
    const limits = [9000, 2000, 300] as const;
    const maxExtra = [1, 1, 0] as const;
    for (const lod of [0, 1, 2] as const) {
      const s = stats(petrinTower(lod));
      expect(s.bad).toBe(0);
      expect(s.extraDraw).toBeLessThanOrEqual(maxExtra[lod]);
      expect(s.tris).toBeLessThanOrEqual(limits[lod]);
      expect(s.box.max.y).toBeCloseTo(PETRIN_TOTAL_HEIGHT, 0);
      expect(s.box.min.y).toBeLessThanOrEqual(0);
    }
  });

  it('zachová UV souřadnice atlasu (mříž, oblouky, zábradlí, okna, vchod, cihly) i po LandmarkBatches.add', () => {
    const group = new THREE.Group();
    const batches = new LandmarkBatches(group);
    const obj = petrinTower(0);
    const lod1 = petrinTower(1);
    const lod2 = petrinTower(2);
    group.add(obj);
    batches.add(obj, [lod1, lod2]);

    const a0 = takeAtlas(obj)!;
    const a1 = takeAtlas(lod1)!;
    expect(a0).toBeTruthy();
    expect(a1).toBeTruthy();
    for (const m of [a0, a1]) {
      const uv = m.geometry.attributes.uv;
      const pos = m.geometry.attributes.position;
      expect(uv, 'atlas uv attribute').toBeDefined();
      expect(uv.count).toBe(pos.count);
      expect(m.geometry.attributes.lodDoor, 'atlas lodDoor attribute').toBeDefined();
      let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i), v = uv.getY(i);
        expect(Number.isFinite(u) && Number.isFinite(v)).toBe(true);
        if (u < minU) minU = u; if (u > maxU) maxU = u;
        if (v < minV) minV = v; if (v > maxV) maxV = v;
      }
      expect(minU).toBeGreaterThanOrEqual(0);
      expect(maxU).toBeLessThanOrEqual(1);
      expect(minV).toBeGreaterThanOrEqual(0);
      expect(maxV).toBeLessThanOrEqual(1);
    }
    // LOD0 musí pokrýt i spodní pravou buňku oken/cihel (u > 0,5 a v < 0,5)
    const uv0 = a0.geometry.attributes.uv;
    let hasWinOrBrick = false;
    for (let i = 0; i < uv0.count; i++) {
      if (uv0.getX(i) > 0.5 && uv0.getY(i) < 0.5) { hasWinOrBrick = true; break; }
    }
    expect(hasWinOrBrick).toBe(true);
  });

  it('kreslí pro každou úroveň LOD vlastní atlasovou síť, prolíná ji přes lodDoor a drží LOD1 do 2 000 trojúhelníků', () => {
    const group = new THREE.Group();
    const batches = new LandmarkBatches(group);
    const obj = petrinTower(0);
    const lod1 = petrinTower(1);
    const lod2 = petrinTower(2);
    const baseTris = [stats(obj).tris - meshTris(takeAtlas(obj)!), stats(lod1).tris - meshTris(takeAtlas(lod1)!), stats(lod2).tris];
    group.add(obj);
    const entry = batches.add(obj, [lod1, lod2]);
    const a0 = takeAtlas(obj)!;
    const a1 = takeAtlas(lod1)!;
    obj.add(a1);

    const renderedTris = () => {
      let t = baseTris[entry.level];
      if (a0.visible) t += meshTris(a0);
      if (a1.visible) t += meshTris(a1);
      return t;
    };

    entry.level = 0; entry.steps = 0; syncPetrinAtlas(entry, a0, a1);
    expect(a0.visible).toBe(true);
    expect(a0.castShadow).toBe(true);
    expect(a1.visible).toBe(false);
    expect(a1.castShadow).toBe(false);
    expect(renderedTris()).toBeLessThanOrEqual(9000);

    entry.level = 0; entry.steps = 8; syncPetrinAtlas(entry, a0, a1);
    expect(a0.visible).toBe(true);
    expect(a0.castShadow).toBe(true);
    expect(a1.visible).toBe(true);
    expect(a1.castShadow).toBe(false);
    expect(a0.geometry.attributes.lodDoor.getX(0)).toBe(8);
    expect(a1.geometry.attributes.lodDoor.getX(0)).toBe(-8);

    entry.level = 1; entry.steps = 0; syncPetrinAtlas(entry, a0, a1);
    expect(a0.visible).toBe(false);
    expect(a0.castShadow).toBe(false);
    expect(a1.visible).toBe(true);
    expect(a1.castShadow).toBe(true);
    expect(renderedTris()).toBeLessThanOrEqual(2000);

    entry.level = 1; entry.steps = 8; syncPetrinAtlas(entry, a0, a1);
    expect(a0.visible).toBe(false);
    expect(a0.castShadow).toBe(false);
    expect(a1.visible).toBe(true);
    expect(a1.castShadow).toBe(true);
    expect(a1.geometry.attributes.lodDoor.getX(0)).toBe(8);

    entry.level = 2; entry.steps = 0; syncPetrinAtlas(entry, a0, a1);
    expect(a0.visible).toBe(false);
    expect(a0.castShadow).toBe(false);
    expect(a1.visible).toBe(false);
    expect(a1.castShadow).toBe(false);
    expect(renderedTris()).toBeLessThanOrEqual(300);
  });

  it('skrývá všechny OSM části rozhledny včetně nízké podezdívky 27337091 (h=2)', () => {
    const [tx, tz] = toLocal(PETRIN_LAT, PETRIN_LON);
    const tile = decodeTile(readFileSync(`public/data/world/t_${Math.floor(tx / TILE_SIZE)}_${Math.floor(tz / TILE_SIZE)}.bin`));
    for (const id of [27337091, 453258654, 456174848, 467431208, 467431211]) {
      const b = tile.buildings.find((x) => x.id === id);
      expect(b, `OSM ${id}`).toBeDefined();
      expect(isHiddenBuilding(b!), `isHiddenBuilding(${id})`).toBe(true);
    }
  });

  it('má prohnuté nohy, nástavbu asi 1,4× výšky kabiny a ověřené rozměry', () => {
    expect(petrinLegRadius(0)).toBeCloseTo(PETRIN_BASE_RADIUS, 3);
    expect(petrinLegRadius(PETRIN_CABIN_Y)).toBeLessThan(3);
    const slopeLow = petrinLegRadius(0) - petrinLegRadius(10);
    const slopeHigh = petrinLegRadius(30) - petrinLegRadius(40);
    expect(slopeLow).toBeGreaterThan(slopeHigh * 2);
    expect(petrinLegRadius(PETRIN_GALLERY_Y)).toBeLessThan(7.45);
    const cabinH = PETRIN_CABIN_ROOF_Y - PETRIN_CABIN_Y;
    const crownH = PETRIN_CROWN_Y - PETRIN_CABIN_ROOF_Y;
    expect(crownH / cabinH).toBeGreaterThan(1.25);
  });

  it('rozsvítí okna pavilonu v noci jen v otevírací době (ve dne a po zavření zůstávají tmavá)', () => {
    setPetrinNightState(true, 1);
    expect(getPetrinWinGlow()).toBe(1);
    setPetrinNightState(true, 1.5);
    expect(getPetrinWinGlow()).toBe(1);
    setPetrinNightState(false, 1);
    expect(getPetrinWinGlow()).toBe(0);
    setPetrinNightState(true, 0);
    expect(getPetrinWinGlow()).toBe(0);
    setPetrinNightState(false, 0);
    expect(getPetrinWinGlow()).toBe(0);
  });

  it('používá chladný šedomodrý ocelový nátěr místo hnědého', () => {
    const colors: THREE.Color[] = [];
    petrinTower(0).traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      colors.push((m.material as THREE.MeshStandardMaterial).color);
    });
    const steel = colors.filter((c) => c.b >= c.r);
    expect(steel.length).toBeGreaterThanOrEqual(4);
  });

  it('výhled sedí v prosklené kabině (52,7 m), zachovává photoHeight 58 m pro drona a nemá v cestě vlastní model', () => {
    const lm = LANDMARKS.find((l) => l.id === 'petrin')!;
    expect(lm.viewHeight).toBeCloseTo(52.7, 2);
    expect(lm.photoHeight).toBe(58);
    expect(PETRIN_CABIN_Y).toBeLessThan(lm.viewHeight!);
    expect(lm.viewHeight!).toBeLessThan(PETRIN_CABIN_ROOF_Y);
    const tower = petrinTower(0);
    const ray = new THREE.Raycaster();
    // Oběh kamery těsně před vnější hranou římsy/okapu kabiny (max 4,43 m + ~12 cm rezerva)
    expect(PETRIN_VIEWPOINT_R).toBeGreaterThan(PETRIN_CABIN_RADIUS + 0.15);
    // Stejný paprsek jako v CameraRig (sin yaw, −sin pitch, cos yaw), po 1° kolem dokola, pro výchozí i krajní povolené sklony
    for (const pitch of [-0.9, 0.15, 1.35]) {
      const cp = Math.cos(pitch), sp = -Math.sin(pitch);
      for (let deg = 0; deg < 360; deg++) {
        const yaw = (deg * Math.PI) / 180;
        const eye = new THREE.Vector3(Math.sin(yaw) * PETRIN_VIEWPOINT_R, lm.viewHeight!, Math.cos(yaw) * PETRIN_VIEWPOINT_R);
        const dir = new THREE.Vector3(Math.sin(yaw) * cp, sp, Math.cos(yaw) * cp).normalize();
        ray.set(eye, dir);
        const hits = ray.intersectObject(tower, true).filter((h) => h.distance < 60);
        expect(hits.length, `deg=${deg} pitch=${pitch}`).toBe(0);
      }
    }
  });

  it('kolize odpovídá podezdívce, patkám i šachtě, loadedSpot vyvede pozici (5; 0) ven a vchod je v dosahu 16 m', () => {
    const segs: { ax: number; az: number; bx: number; bz: number; base: number; top: number; id: number }[] = [];
    const footprints: { key: string; len: number }[] = [];
    const fake = {
      groundAt: () => ({ y: 100 }),
      addSeg: (s: typeof segs[number]) => segs.push(s),
      addSolidFootprint: (key: string, p: ArrayLike<number>) => footprints.push({ key, len: p.length }),
    } as unknown as Collision;
    const [tx, tz] = toLocal(PETRIN_LAT, PETRIN_LON);
    petrinCollision(fake, tx, tz);
    // podezdívka (8) + 8 patek × 4 + šachta (4) = 44 segmentů + 1 uzavřený půdorys podezdívky
    expect(segs.length).toBe(44);
    expect(footprints).toEqual([{ key: 'petrin-plinth', len: 16 }]);

    // Reálná Collision na rovině: pozice (5; 0) uvnitř podezdívky musí skončit venku na volném místě
    const real = new Collision(
      { bbox: { minX: -2000, maxX: 0, minZ: 0, maxZ: 1000 }, heightAt: () => 100, waterLevelAt: () => -10, isWater: () => false, water: { pool: () => 0 } } as never,
      { walls: [], deckAt: () => null } as never,
    );
    petrinCollision(real, tx, tz);
    const apothem = PETRIN_PLINTH_R * Math.cos(Math.PI / 8);
    expect(real.inside(tx + 5, tz, 100.5)).toBe(true);
    const moved = loadedSpot(real, tx + 5, tz, 100);
    expect(Math.hypot(moved.x - tx, moved.z - tz)).toBeGreaterThanOrEqual(apothem + 0.25);
    expect(real.inside(moved.x, moved.z, 100.5)).toBe(false);
    expect(real.resolve(moved.x, moved.z, 0.3, 100, 1.8).hit).toBe(false);

    // Jižní vstup na stěně 1 leží v dosahu interakce s maxDist = 16 m
    const lm = LANDMARKS.find((l) => l.id === 'petrin')!;
    const [lx, lz] = toLocal(lm.lat, lm.lon);
    const midA = PETRIN_ANGLE + (1.5 / 8) * Math.PI * 2;
    const ex = tx + Math.cos(midA) * (apothem + 1.0);
    const ez = tz + Math.sin(midA) * (apothem + 1.0);
    expect(canReachTower(Math.hypot(ex - lx, ez - lz), 0, 0, 16)).toBe(true);
    expect(PETRIN_SHAFT_R).toBeGreaterThan(0);
  });
});
