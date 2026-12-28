// Dávky památek (B0, #55, #119): geometrie ve světě, instance po úrovních detailu, pohyblivé díly přes setMatrix
// (v klidu jednotková matice); hrubší úrovně gotických věží zachovávají siluetu a kolize.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { LandmarkBatches, type LandmarkEntry } from '../../src/world/Landmarks';
import { ColorBatch } from '../../src/world/colorBatch';
import { TOWER_MODELS, TowerKit } from '../../src/world/towerModels';
import { lodLevelHyst, LOD_DIST } from '../../src/world/viewLod';

const stone = new THREE.MeshStandardMaterial({ color: '#808080', metalness: 0 });
const gold = new THREE.MeshStandardMaterial({ color: '#d8b04a', metalness: 0.9 });
const tris = (o: THREE.Object3D) => {
  let n = 0;
  o.traverse((m) => { const g = (m as THREE.Mesh).geometry; if ((m as THREE.Mesh).isMesh) n += (g.index ? g.index.count : g.attributes.position.count) / 3; });
  return n;
};
const bounds = (o: THREE.Object3D) => { o.updateMatrixWorld(true); return new THREE.Box3().setFromObject(o); };

describe('LandmarkBatches', () => {
  const model = (detail: boolean) => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.BoxGeometry(4, 10, 4).translate(0, 5, 0), stone));
    if (detail) g.add(new THREE.Mesh(new THREE.SphereGeometry(0.5).translate(0, 10.5, 0), gold));
    return g;
  };

  const inst = (e: LandmarkEntry, b: ColorBatch, level = 0) => e.slots.find((s) => s.inst[0]?.batch === b || s.inst[level]?.batch === b)!.inst[level]!;

  it('po oříznutí zabírá dávka jen obsazené místo, smazaná geometrie místo uvolní a další přidání projde', () => {
    const batch = new ColorBatch(new THREE.MeshStandardMaterial({ vertexColors: true }), { name: 't', vertices: 32 });
    const box = () => new THREE.BoxGeometry(1, 1, 1);
    const ids = Array.from({ length: 6 }, (_, i) => batch.addGeometry(box().translate(i * 3, 0, 0)));
    ids.forEach((g) => batch.addInstance(g));
    const size = () => batch.mesh.geometry.attributes.position.count;
    expect(size()).toBe(256);
    batch.trim();
    expect(size()).toBe(Math.ceil(6 * 24 * (1 + 1 / 16)));
    batch.deleteGeometry(ids[0]);
    batch.trim();
    expect(size()).toBe(Math.ceil(5 * 24 * (1 + 1 / 16)));
    // poslední kvádr se po zhuštění posunul na místo smazaného, jeho vrcholy zůstaly
    const last = batch.mesh.getBoundingBoxAt(ids[5], new THREE.Box3())!;
    const range = batch.mesh.getGeometryRangeAt(ids[5])!;
    expect(range.vertexStart).toBe(4 * 24);
    expect(batch.mesh.geometry.attributes.position.getX(range.vertexStart)).toBeGreaterThanOrEqual(last.min.x);
    expect(batch.mesh.geometry.attributes.position.getX(range.vertexStart)).toBeLessThanOrEqual(last.max.x);
    for (let i = 0; i < 4; i++) batch.add(box());
    expect(size()).toBeLessThan(2 * 9 * 24);
  });

  it('geometrie ve světových souřadnicích, statická instance s jednotkovou maticí', () => {
    const b = new LandmarkBatches(new THREE.Group());
    const obj = model(true);
    obj.position.set(-1500, 120, 300); obj.rotation.y = 0.4;
    const e = b.add(obj, [model(false)]);
    const m = b.matte.mesh;
    const { id } = inst(e, b.matte);
    const box = m.getBoundingBoxAt(m.getGeometryIdAt(id), new THREE.Box3())!;
    // kvádr 4 × 10 × 4 otočený o 0,4 rad kolem svislé osy: půdorys ±(2 cos 0,4 + 2 sin 0,4)
    expect(box.min.x).toBeCloseTo(-1500 - 2 * (Math.cos(0.4) + Math.sin(0.4)), 3);
    expect(box.max.y).toBeCloseTo(130, 3);
    expect(m.getMatrixAt(id, new THREE.Matrix4()).equals(new THREE.Matrix4())).toBe(true);
    // obalová koule z rámce památky (nezávislá na natočení)
    expect(e.center.distanceTo(new THREE.Vector3(-1500, 125.5, 300))).toBeLessThan(0.6);
    expect(e.radius).toBeLessThan(6.2);
    // statické meshe se přesunuly do dávek
    expect(obj.children.length).toBe(0);
  });

  it('podrobný model vrhá stín úrovní 1, hlavní průchod ani viditelnost se nemění', () => {
    const b = new LandmarkBatches(new THREE.Group());
    const obj = model(true), part = new THREE.Group();
    part.userData.part = 'figura'; part.add(new THREE.Mesh(new THREE.SphereGeometry(0.4), stone)); obj.add(part);
    const e = b.add(obj, [model(false)]), plain = b.add(model(true), []);
    const { mesh } = b.matte, near = inst(e, b.matte), far = inst(e, b.matte, 1), figure = e.parts.get('figura')!.slots[0].inst[0]!;
    const single = inst(plain, b.matte), camera = new THREE.OrthographicCamera(-50, 50, 50, -50, 0, 100);
    camera.position.set(0, 0, 50); camera.updateMatrixWorld();
    const shown = () => [near, far, figure, single].map((i) => mesh.getVisibleAt(i.id));
    const pass = () => {
      const m = mesh as unknown as { onBeforeShadow(...a: unknown[]): void; onAfterShadow(...a: unknown[]): void };
      m.onBeforeShadow({}, null, null, camera, mesh.geometry, mesh.customDepthMaterial);
      const during = shown();
      m.onAfterShadow();
      return during;
    };
    const normal = [true, false, true, true];
    e.coarseShadow = true;
    expect(pass()).toEqual([false, true, false, true]);
    expect(shown()).toEqual(normal);
    // přechod úrovní má masku pro obě podoby, výměna v něm neplatí
    b.setLevel(e, 0, 5);
    expect(pass()).toEqual([true, true, true, true]);
    // po návratu nesmí úrovni 1 zůstat maska, jinak by v jejím stínu byly díry
    b.setLevel(e, 0, 0);
    const range = mesh.getGeometryRangeAt(far.geo)!;
    expect(mesh.geometry.attributes.lodDoor.getX(range.vertexStart)).toBe(0);
    expect(pass()).toEqual([false, true, false, true]);
    b.setLevel(e, 1);
    expect(pass()).toEqual([false, true, false, true]);
    b.setLevel(e, 0);
    b.setVisible(e, false);
    expect(pass()).toEqual([false, false, false, true]);
    b.setVisible(e, true);
    // Ultra: stín z plného modelu
    b.fullDetail = true;
    expect(pass()).toEqual(normal);
    expect(shown()).toEqual(normal);
    // bez souhlasu památky zůstává stín plný
    b.fullDetail = false; e.coarseShadow = false;
    b.setLevel(e, 1); b.setLevel(e, 0);
    expect(pass()).toEqual(normal);
  });

  it('plocha, která je jen v úrovni 1, stín vrhá a v hlavním průchodu zůstane skrytá', () => {
    // kovová koule jen v hrubší úrovni
    const b = new LandmarkBatches(new THREE.Group()), e = b.add(model(false), [model(true)]);
    e.coarseShadow = true;
    const slot = e.slots.find((s) => !s.inst[0] && s.inst[1])!, { id, batch } = slot.inst[1]!;
    const m = batch.mesh as unknown as { onBeforeShadow(...a: unknown[]): void; onAfterShadow(...a: unknown[]): void };
    const camera = new THREE.OrthographicCamera(-50, 50, 50, -50, 0, 100);
    camera.position.set(0, 0, 50); camera.updateMatrixWorld();
    expect(batch.mesh.getVisibleAt(id)).toBe(false);
    m.onBeforeShadow({}, null, null, camera, batch.mesh.geometry, batch.mesh.customDepthMaterial);
    expect(batch.mesh.getVisibleAt(id)).toBe(true);
    m.onAfterShadow();
    expect(batch.mesh.getVisibleAt(id)).toBe(false);
  });

  it('přidá stupňovanou výzdobu do existující dávky bez nového renderer mesh', () => {
    const group = new THREE.Group();
    const b = new LandmarkBatches(group, false, { eager: false });
    const shared = new ColorBatch(new THREE.MeshStandardMaterial({ vertexColors: true }), { name: 'bridges', vertices: 256 });
    const obj = model(true);
    obj.position.set(24, 5, -12);
    const e = b.add(obj, [model(false)], true, shared);
    const slots = e.slots.flatMap(s => s.inst).filter((li): li is NonNullable<typeof li> => li !== null);
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.every(li => li.batch === shared)).toBe(true);
    expect(group.children).toHaveLength(0);
    const first = slots[0]!;
    expect(shared.mesh.getMatrixAt(first.id, new THREE.Matrix4()).equals(new THREE.Matrix4())).toBe(true);
    b.setLevel(e, 1);
    expect(first.batch.mesh.getVisibleAt(first.id)).toBe(false);
  });

  it('úroveň detailu přepíná viditelnost instancí úrovní, díl chybějící na úrovni se skryje', () => {
    const b = new LandmarkBatches(new THREE.Group());
    const obj = model(true);
    obj.position.set(100, 0, 0);
    const e = b.add(obj, [model(false)]);
    expect(e.levels).toBe(2);
    const matte = e.slots.find((s) => s.inst[0]?.batch === b.matte)!, metal = e.slots.find((s) => s.inst[0]?.batch === b.metal)!;
    expect(matte.inst[0]!.geo).not.toBe(matte.inst[1]!.geo);
    expect(metal.inst[1]).toBeNull();
    const vis = (li: { batch: ColorBatch; id: number } | null) => !!li && li.batch.mesh.getVisibleAt(li.id);
    expect([vis(matte.inst[0]), vis(matte.inst[1]), vis(metal.inst[0])]).toEqual([true, false, true]);
    b.updateLod(new THREE.Vector3(100, 0, 3000), 1);
    expect(e.level).toBe(1);
    expect([vis(matte.inst[0]), vis(matte.inst[1]), vis(metal.inst[0])]).toEqual([false, true, false]);
    b.updateLod(new THREE.Vector3(100, 0, 20), 1);
    expect(e.level).toBe(0);
    expect([vis(matte.inst[0]), vis(matte.inst[1]), vis(metal.inst[0])]).toEqual([true, false, true]);
    b.updateLod(new THREE.Vector3(100, 0, 20), 1, 1);
    expect(e.level).toBe(1);
  });

  it('mezi cullingy mají oba modely opačnou masku i ve společné dávce', () => {
    const b = new LandmarkBatches(new THREE.Group());
    const e = b.add(model(false), [model(false)]);
    const at = (d: number) => e.center.clone().add(new THREE.Vector3(e.radius + d, 0, 0));
    const end = LOD_DIST.landmarks[0];
    b.updateLod(at(end - 35), 1);
    b.updateDoors(at(end - 15));
    const mask = () => e.slots[0].inst.map(li => {
      const m = li!.batch.mesh;
      return m.getVisibleAt(li!.id) ? m.geometry.attributes.lodDoor.getX(m.getGeometryRangeAt(li!.geo)!.vertexStart) : null;
    });
    expect(mask()).toEqual([8, -8]);
    b.updateDoors(at(end + 35));
    expect(mask()).toEqual([null, 0]);
    b.updateLod(at(end - 15), 1, 0);
    expect(mask()).toEqual([0, null]);
  });

  it('kompaktní dávka zachová oba LOD, matný i kovový povrch a původní viditelnost', () => {
    const group = new THREE.Group();
    const b = new LandmarkBatches(group, true);
    const e = b.add(model(true), [model(false)]);
    const [stone0, stone1] = e.slots[0].inst;
    const metal0 = e.slots[1].inst[0]!;
    expect(group.children).toEqual([b.matte.mesh]);
    for (const li of [stone0, stone1, metal0]) expect(li?.batch).toBe(b.matte);
    const m = b.matte.mesh;
    expect(m.userData.fallbackCompact).toBe(true);
    const surface = (geo: number) => {
      const i = m.getGeometryRangeAt(geo)!.vertexStart;
      const a = m.geometry.attributes.landmarkSurface;
      return [a.getX(i), a.getY(i)];
    };
    expect(surface(stone0!.geo)).toEqual([Math.fround(0.9), 0]);
    expect(surface(stone1!.geo)).toEqual([Math.fround(0.9), 0]);
    expect(surface(metal0.geo)).toEqual([Math.fround(0.3), Math.fround(0.9)]);
    const vis = () => [stone0!, stone1!, metal0].map(li => m.getVisibleAt(li.id));
    expect(vis()).toEqual([true, false, true]);
    b.setLevel(e, 0, 7);
    expect(vis()).toEqual([true, true, true]);
    b.setLevel(e, 1);
    expect(vis()).toEqual([false, true, false]);
  });

  it('pořadí v dávce: statická část, díly v klidu, stále pohyblivé díly (userData.moving) nakonec', () => {
    const b = new LandmarkBatches(new THREE.Group(), true);
    const obj = new THREE.Group();
    const piece = (name: string | null, moving = false) => {
      const g = new THREE.Group();
      if (name) g.userData.part = name;
      if (moving) g.userData.moving = true;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), stone));
      obj.add(g);
    };
    piece('hand', true); piece('door'); piece(null);
    const e = b.add(obj);
    const start = (li: { geo: number }) => b.matte.mesh.getGeometryRangeAt(li.geo)!.start;
    const st = start(e.slots[0].inst[0]!), door = start(e.parts.get('door')!.slots[0].inst[0]!), hand = start(e.parts.get('hand')!.slots[0].inst[0]!);
    expect(st).toBeLessThan(door);
    expect(door).toBeLessThan(hand);
  });

  it('pohyblivý díl má vlastní instanci, v klidu jednotkovou matici a hýbe se přes setPart', () => {
    const b = new LandmarkBatches(new THREE.Group());
    const obj = model(false);
    const hand = new THREE.Group();
    hand.userData.part = 'hand';
    hand.position.set(0, 8, 2.1);
    hand.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.5, 0.05).translate(0, 0.75, 0), gold));
    obj.add(hand);
    obj.position.set(10, 0, 20); obj.rotation.y = Math.PI / 2;
    const e = b.add(obj);
    const p = e.parts.get('hand')!;
    expect(p.slots.length).toBe(1);
    const s = p.slots[0].inst[0]!;
    const mat = () => b.metal.mesh.getMatrixAt(s.id, new THREE.Matrix4());
    expect(mat().equals(new THREE.Matrix4())).toBe(true);
    // špička ručičky: [0, 8 + 1,5, 2,1] v rámci památky otočeném o 90° → x + 2,1
    const tip = new THREE.Vector3(12.1, 9.5, 20);
    const box = b.metal.mesh.getBoundingBoxAt(s.geo, new THREE.Box3())!;
    expect(box.max.y).toBeCloseTo(9.5, 4);
    b.setPart(e, 'hand', new THREE.Matrix4().makeRotationZ(Math.PI));
    // otočení o 180° kolem osy dílu: špička míří dolů (y 6,5), x zůstává
    const moved = tip.clone().applyMatrix4(mat());
    expect(moved.y).toBeCloseTo(6.5, 3);
    expect(moved.x).toBeCloseTo(12.1, 3);
    b.setPart(e, 'hand', new THREE.Matrix4().makeRotationZ(0));
    expect(mat().equals(new THREE.Matrix4())).toBe(true);
  });
});

describe('LOD gotických věží (#45)', () => {
  it.each(Object.entries(TOWER_MODELS))('%s – hrubší úrovně mají méně trojúhelníků, stejnou siluetu a kolize', (key, f) => {
    const kits = [0, 1, 2].map((lod) => { const k = new TowerKit(); k.lod = lod; f(k); return k; });
    const t = kits.map((k) => tris(k.group));
    expect(t[1], key).toBeLessThan(t[0] * 0.7);
    expect(t[2], key).toBeLessThanOrEqual(t[1]);
    const b0 = bounds(kits[0].group);
    for (const k of kits.slice(1)) {
      const b = bounds(k.group);
      // Z dálky zůstanou křídla koleje z OSM, vlastní geometrie jen v obálce věže.
      if (key === 'klementinum' && k.lod === 2) {
        expect(b.max.y).toBeCloseTo(b0.max.y);
        // vzdálená podoba má i vysazený ochoz, ne křídla koleje
        expect(b.getSize(new THREE.Vector3()).x).toBeLessThan(10.1);
        expect(b.getSize(new THREE.Vector3()).z).toBeLessThan(10.1);
        continue;
      }
      // obálka do 0,6 m (makovice bez koule, parapet bez tloušťky stěny)
      // Silueta konventu zachová výšku dvojvěží a rozsah křídel, nikoli vikýře ani přístavky.
      if (key === 'strahovMonastery' && k.lod === 2) {
        expect(b.max.y).toBeCloseTo(b0.max.y);
        for (const ax of ['x', 'z'] as const) {
          expect(Math.abs(b.min[ax] - b0.min[ax])).toBeLessThan(12);
          expect(Math.abs(b.max[ax] - b0.max[ax])).toBeLessThan(12);
        }
        continue;
      }
      for (const ax of ['x', 'y', 'z'] as const) {
        expect(Math.abs(b.min[ax] - b0.min[ax]), `${key} lod ${k.lod} min ${ax}`).toBeLessThan(0.6);
        expect(Math.abs(b.max[ax] - b0.max[ax]), `${key} lod ${k.lod} max ${ax}`).toBeLessThan(0.6);
      }
      expect(k.walls, key).toEqual(kits[0].walls);
    }
  });

  it('hystereze LOD: zpět na jemnější úroveň až o 8 % blíž', () => {
    const [t0] = LOD_DIST.landmarks;
    expect(lodLevelHyst(t0 + 1, LOD_DIST.landmarks, 1, 0)).toBe(1);
    expect(lodLevelHyst(t0 - 1, LOD_DIST.landmarks, 1, 1)).toBe(1);
    expect(lodLevelHyst(t0 * 0.9, LOD_DIST.landmarks, 1, 1)).toBe(0);
    expect(lodLevelHyst(t0 * 0.9, LOD_DIST.landmarks, 1, 0)).toBe(0);
    expect(lodLevelHyst(1e5, LOD_DIST.landmarks, 1, 0)).toBe(2);
  });
});
