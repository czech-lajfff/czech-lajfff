import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildLodGeometry, minAreaRect, simplifyLodList, LOD_MIN_AREA } from '../../src/world/buildingGeometry';
import { blockLevel, coarseBlockDistance, COARSE_BLOCKS, buildingBlockDistances, buildingBlockScale, buildingDetailRange, lodLevel, lodScale, LOD_DIST, viewFraction } from '../../src/world/viewLod';
import { ColorBatch } from '../../src/world/colorBatch';
import { Avatar } from '../../src/player/Avatar';
import { BONE_COUNT } from '../../src/player/avatarPose';
import { acquireAvatarGeometry, makeBones, releaseAvatarGeometry } from '../../src/player/avatarRig';
import { HAND_BONES } from '../../src/player/simpleHand';
import { ringArea } from '../../src/core/util';
import type { LodBuilding } from '../../src/data/types';

const lb = (p: number[], h = 15): LodBuilding => ({ id: 1, h, p: new Float32Array(p) });

describe('LOD2/LOD3 budov', () => {
  it('opsaný obdélník L-obrysu má plochu obálky a stejnou orientaci', () => {
    // L: 20 × 20 bez čtverce 10 × 10 (CCW v x, z)
    const L = [0, 0, 20, 0, 20, 10, 10, 10, 10, 20, 0, 20];
    const r = minAreaRect(L);
    expect(r).toHaveLength(8);
    expect(Math.abs(ringArea(r))).toBeCloseTo(400, 3);
    expect(Math.sign(ringArea(r))).toBe(Math.sign(ringArea(L)));
    const rev: number[] = [];
    for (let i = L.length - 2; i >= 0; i -= 2) rev.push(L[i], L[i + 1]);
    expect(Math.sign(ringArea(minAreaRect(rev)))).toBe(Math.sign(ringArea(rev)));
  });
  it('otočený obdélník najde v původní orientaci', () => {
    const a = 0.4, c = Math.cos(a), s = Math.sin(a);
    const pts = [[0, 0], [30, 0], [30, 12], [15, 14], [0, 12]].flatMap(([x, z]) => [x * c - z * s, x * s + z * c]);
    expect(Math.abs(ringArea(minAreaRect(pts)))).toBeCloseTo(30 * 14, 1);
  });
  it('LOD2 vynechá malé budovy, obrysy nad 4 body nahradí obdélníkem a má méně trojúhelníků', () => {
    const list = [
      { b: lb([0, 0, 8, 0, 8, 8, 0, 8]), base: 200 }, // 64 m²: v LOD2 vypadne
      { b: lb([20, 0, 40, 0, 40, 10, 30, 10, 30, 20, 20, 20]), base: 200 }, // L 300 m²
      { b: lb([50, 0, 80, 0, 80, 20, 50, 20]), base: 200 }, // 600 m²
    ].map((x) => ({ ...x, tx: 0, tz: 0 }));
    const l2 = simplifyLodList(list, LOD_MIN_AREA[2]);
    expect(l2).toHaveLength(2);
    expect(l2[0].b.p).toHaveLength(8);
    expect(simplifyLodList(list, LOD_MIN_AREA[3])).toHaveLength(1);
    const tris = (l: typeof list) => buildLodGeometry(l)!.index.length / 3;
    expect(tris(l2)).toBeLessThan(tris(list));
    expect(buildLodGeometry(simplifyLodList(list, 1e6))).toBeNull();
  });
  it('ponechá běžný dosah budov mimo dav a stáhne jej pouze podle blízkých živých diváků', () => {
    expect(buildingDetailRange(1400, 900, 0)).toBe(700);
    expect(buildingDetailRange(1400, 900, 0.5)).toBe(560);
    expect(buildingDetailRange(1400, 900, 1)).toBe(420);
    expect(buildingDetailRange(1000, 900, 1)).toBe(400);
    expect(buildingDetailRange(4000, 900, 0)).toBe(900);
  });
  it('při průletu plynule zkrátí dosah fasád podle výšky nad terénem a kvality', () => {
    const range = (dd: number, height: number, crowd = 0) =>
      buildingDetailRange(dd, 900, crowd, viewFraction(dd, height));
    expect(range(1400, 60)).toBe(700);
    expect(range(1400, 105)).toBeCloseTo(544.44, 2);
    expect(range(1400, 105, 1)).toBe(420);
    expect(range(1400, 150)).toBe(400);
    expect(range(1000, 600)).toBe(400);
    expect(range(1800, 150)).toBe(900);
  });
  it('v davu zjednoduší vzdálené bloky, zachová bližší střechy a nezkrátí znovu průlet', () => {
    const level = (d: number, share: number) => lodLevel(d, LOD_DIST.blocks, buildingBlockScale(1, share, 1800));
    expect(level(2000, 0)).toBe(0);
    expect(level(2000, 0.5)).toBe(0);
    expect(level(2000, 1)).toBe(1);
    expect(level(1870, 1)).toBe(0);
    const air = viewFraction(1400, 150);
    expect(buildingBlockScale(air, 1, 1400)).toBe(air);
  });
  it('odvodí společné měřítko podle davu před omezením pásu střech', () => {
    const scale = (share: number, dd = 1400) => buildingBlockScale(1, share, dd);
    expect(scale(0)).toBe(0.9);
    expect(scale(0.5)).toBeCloseTo(0.89);
    expect(lodLevel(1716, LOD_DIST.blocks, scale(1))).toBe(0);
    expect(lodLevel(1800, LOD_DIST.blocks, scale(1))).toBe(1);
    expect(scale(1, 1600)).toBeCloseTo(0.815);
    expect(scale(1, 1800)).toBeCloseTo(0.85);
    expect(scale(2, 1000)).toBe(scale(1));
    expect(scale(-1)).toBe(scale(0));
    expect(buildingDetailRange(1400, 900, 1)).toBe(420);
  });
  it('při změně dohledu upraví základní měřítko nezávisle na dosahu fasád', () => {
    const scale = (dd: number) => buildingBlockScale(1, 0, dd);
    expect(lodLevel(1980, LOD_DIST.blocks, scale(1400))).toBe(0);
    expect(lodLevel(2000, LOD_DIST.blocks, scale(1400))).toBe(1);
    expect(scale(1600)).toBeCloseTo(0.95);
    expect(scale(1800)).toBe(1);
    expect(scale(4000)).toBe(1);
    expect(buildingBlockScale(1, 1, 1400)).toBe(0.78);
    expect(buildingDetailRange(1400, 900, 0)).toBe(700);
  });
  it('omezí jen pás členitých střech za fasádami, zachová prolnutí i vzdálené siluety', () => {
    for (const dd of [1000, 1400, 1600, 1800, 2400]) for (const crowd of [0, 0.5, 1]) for (const height of [0, 150]) {
      const air = viewFraction(dd, height);
      const detail = buildingDetailRange(dd, 900, crowd, air);
      const scale = lodScale(dd) * buildingBlockScale(air, crowd, dd);
      const [end, far] = buildingBlockDistances(scale, detail, dd);
      expect(end).toBeGreaterThan(detail);
      expect(far).toBe(LOD_DIST.blocks[1] * scale);
      if (dd <= 1400) expect(end).toBe(detail + dd / 4);
      if (dd >= 1800) expect(end).toBe(LOD_DIST.blocks[0] * scale);
    }
    expect(buildingBlockDistances(0.55, 0)).toEqual(LOD_DIST.blocks.map(d => d * 0.55));
  });
  it('zúží pás střech při zaplnění davu, zachová prolnutí, siluety a vysokou kvalitu', () => {
    const range = (share: number, dd = 1400) => {
      const detail = buildingDetailRange(dd, 900, share);
      const scale = lodScale(dd) * buildingBlockScale(1, share, dd);
      const [end, far] = buildingBlockDistances(scale, detail, dd, share);
      expect(end).toBeGreaterThan(detail + 16);
      expect(far).toBe(LOD_DIST.blocks[1] * scale);
      if (dd >= 1800) expect(end).toBe(LOD_DIST.blocks[0] * scale);
      return end;
    };
    expect(range(0)).toBe(1050);
    expect(range(0.5)).toBe(822.5);
    expect(range(1)).toBe(595);
    expect(range(2)).toBe(range(1));
    expect(range(-1)).toBe(range(0));
    expect(range(1, 1000)).toBe(525);
    expect(range(1, 1800)).toBeGreaterThan(range(1, 1600));
  });
  it('úroveň detailu podle vzdálenosti a kvality', () => {
    expect(lodLevel(1000, LOD_DIST.blocks)).toBe(0);
    expect(lodLevel(3000, LOD_DIST.blocks)).toBe(1);
    expect(lodLevel(6000, LOD_DIST.blocks)).toBe(2);
    expect(lodLevel(3000, LOD_DIST.blocks, lodScale(1800))).toBe(1);
    expect(lodLevel(2500, LOD_DIST.blocks, lodScale(1800))).toBe(0); // high: prahy × 1,29
    expect(lodScale(1400)).toBe(1);
    expect(lodScale(500)).toBe(0.7);
  });
});

describe('ColorBatch', () => {
  it('roste nad počáteční kapacitu a přepíná geometrii instance', () => {
    const b = new ColorBatch(new THREE.MeshStandardMaterial({ vertexColors: true }), { name: 't', instances: 2, vertices: 30 });
    const box = new THREE.BoxGeometry(1, 1, 1); // 24 vrcholů
    const ids: number[] = [];
    for (let i = 0; i < 5; i++) ids.push(b.add(box, new THREE.Matrix4().makeTranslation(i * 2, 0, 0), new THREE.Color(1, 0, 0)));
    expect(new Set(ids).size).toBe(5);
    expect(b.mesh.instanceCount).toBe(5);
    const g2 = b.addGeometry(new THREE.PlaneGeometry(1, 1));
    b.setGeometry(ids[0], g2);
    expect(b.mesh.getGeometryIdAt(ids[0])).toBe(g2);
    b.setVisible(ids[1], false);
    expect(b.mesh.getVisibleAt(ids[1])).toBe(false);
  });

  it('uvolněná instance vrátí kapacitu a desítky vozů se vejdou do stejné dávky', () => {
    const b = new ColorBatch(new THREE.MeshStandardMaterial({ vertexColors: true }), { name: 't', instances: 4, vertices: 100 });
    const geometry = b.addGeometry(new THREE.BoxGeometry(1, 1, 1));
    for (let round = 0; round < 20; round++) {
      const ids = [0, 1, 2].map(() => b.addInstance(geometry));
      for (const id of ids) b.deleteInstance(id);
    }
    expect(b.mesh.instanceCount).toBe(0);
    expect(b.mesh.maxInstanceCount).toBe(4);
  });
});

describe('Avatar', () => {
  it('je jeden SkinnedMesh s kostrou postavy a obou rukou a tričko přebarví paleta (ne geometrie)', () => {
    const a = new Avatar({ shirt: '#ff0000', pants: '#0000ff' });
    const meshes: THREE.Mesh[] = [];
    a.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    expect(meshes).toHaveLength(1);
    const sm = meshes[0] as THREE.SkinnedMesh;
    expect(sm.isSkinnedMesh).toBe(true);
    // za kostmi, které nastavují pózy, jsou kosti rukou (zápěstí, prsty, palec)
    expect(a.bones).toHaveLength(BONE_COUNT);
    expect(sm.skeleton.bones).toHaveLength(BONE_COUNT + 2 * HAND_BONES);
    expect(sm.skeleton.bones.slice(0, BONE_COUNT).every((b, i) => b === a.bones[i])).toBe(true);
    // síť bez samostatných rukou drží jen kosti póz: prsty nesmí dostat celý dav
    const last = (g: THREE.BufferGeometry) => Math.max(...g.attributes.skinIndex.array), plain = acquireAvatarGeometry(0, undefined, undefined, false);
    expect(makeBones(a.dims)).toHaveLength(BONE_COUNT);
    expect(last(plain)).toBeLessThan(BONE_COUNT);
    expect(last(sm.geometry)).toBe(BONE_COUNT + 2 * HAND_BONES - 1);
    releaseAvatarGeometry(0, undefined, undefined, false);
    expect(sm.geometry.attributes.color).toBeUndefined();
    const red = new THREE.Color('#ff0000'), green = new THREE.Color('#00ff00');
    expect(a.shirtColor.equals(red)).toBe(true);
    const geo = sm.geometry;
    a.setShirt(green);
    expect(a.shirtColor.equals(green)).toBe(true);
    expect(sm.geometry).toBe(geo);
    a.animate(0.1, 2); // chůze bez chyby
    a.dispose();
  });
});

describe('siluety domů od 2,5 km na střední kvalitě', () => {
  const dist = (dd: number, ultra = false) => {
    const scale = lodScale(dd) * buildingBlockScale(1, 0, dd), d = buildingBlockDistances(scale, buildingDetailRange(dd, 900, 0), dd);
    return { d, from: coarseBlockDistance(d[1], dd, ultra) };
  };
  it('zkrátí se jen střední kvalita', () => {
    expect(dist(1400).from).toBe(2500);
    for (const [dd, ultra] of [[1000, false], [1800, false], [2200, true], [1400, true]] as const) {
      const { d, from } = dist(dd, ultra);
      expect(from, `${dd}`).toBe(d[1]);
    }
    // vlastní dohled mezi střední a vysokou: bez skoku
    expect(dist(1799).from).toBeCloseTo(dist(1800).from, -2);
    expect(coarseBlockDistance(4500 * 0.55)).toBe(4500 * 0.55);
    // vlastní dohled pod střední kvalitou beze změny
    for (const dd of [1100, 1200, 1399]) expect(dist(dd).from).toBe(Math.min(3000, dist(dd).d[1]));
  });
  it('kamera kroužící kolem prahu nepřepíná, blíž než 2,5 km siluety nejsou', () => {
    const { d, from } = dist(1400), step = (m: number, level: number) => blockLevel(m, d, from, level);
    let level = 1;
    // pryč: zhrubne až za odstupem
    for (const m of [2400, 2501, 2599, 2540, 2599]) { level = step(m, level); expect(level).toBe(1); }
    level = step(from + COARSE_BLOCKS.gap + 1, level);
    expect(level).toBe(2);
    // zpět: do 2,5 km zůstane hrubý
    for (const m of [2599, 2501, 2580, 2501]) { level = step(m, level); expect(level).toBe(2); }
    level = step(2499, level);
    expect(level).toBe(1);
    // chvění o ±40 m kolem obou mezí přepne nejvýš jednou
    for (const mid of [2500, 2600]) for (const start of [1, 2]) {
      let l = start, flips = 0;
      for (let i = 0; i < 200; i++) { const n = step(mid + 40 * Math.sin(i), l); if (n !== l) flips++; l = n; }
      expect(flips, `${mid} ${start}`).toBeLessThanOrEqual(1);
    }
    expect(step(500, 2)).toBe(0);
    expect(step(d[1] + 1, 0)).toBe(2);
  });
  it('za letu se vrací celý dosah drobných domů, z ochozu a ze země ne', () => {
    const { d } = dist(1400), at = (h: number) => coarseBlockDistance(d[1], 1400, false, h);
    for (const h of [0, 2, 52, 60]) expect(at(h)).toBe(COARSE_BLOCKS.from);
    for (const h of [150, 300, 900]) {
      expect(at(h)).toBe(d[1]);
      for (let m = 100; m < 9000; m += 37) for (const cur of [0, 1, 2]) expect(blockLevel(m, d, at(h), cur)).toBe(lodLevel(m, d));
    }
    // stoupání práh jen posouvá dál, bez skoku
    for (let h = 1; h < 200; h++) { expect(at(h)).toBeGreaterThanOrEqual(at(h - 1)); expect(at(h) - at(h - 1)).toBeLessThan(23); }
  });
  it('dlaždice bez siluet (práh = celý dosah) drží domy na střední kvalitě stejně daleko jako dřív', () => {
    const { d } = dist(1400);
    expect(d[1]).toBeGreaterThan(COARSE_BLOCKS.from + COARSE_BLOCKS.gap);
    for (let m = 100; m < 9000; m += 37) for (const cur of [0, 1, 2]) expect(blockLevel(m, d, d[1], cur)).toBe(lodLevel(m, d));
  });
  it('vysoká a nízká kvalita přepínají přesně jako dosud', () => {
    for (const dd of [1000, 1800, 2200]) {
      const { d, from } = dist(dd, dd === 2200);
      for (let m = 100; m < 9000; m += 37) for (const cur of [0, 1, 2]) expect(blockLevel(m, d, from, cur)).toBe(lodLevel(m, d));
    }
  });
});
