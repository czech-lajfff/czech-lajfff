import { preparedTest } from '../lib/preparedTest';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HOPPER, hopperFloor, HOPPER_OVERHANG, hungBin, PACK_SECONDS, packerPose, WasteLoad, wasteLoad } from '../../src/activities/wasteLoad';
import { BIN_TIP_SECONDS, binLiftPose } from '../../src/activities/wasteLogic';
import { binInset, collectionBin, disposeCollectionBin, HopperModel } from '../../src/activities/wasteModels';

const REAR = -4.1, STEP = 1 / 60;
const filled = (kind: 'paper' | 'plastic' | 'glass' = 'paper') => {
  const load = new WasteLoad([], REAR);
  load.hang(() => wasteLoad(kind, 7));
  return load;
};
const run = (load: WasteLoad, from: number, to: number, each?: () => void) => {
  for (let t = from; t < to; t += STEP) { load.tip({ phase: 'cycle', elapsed: t }); load.update(STEP); each?.(); }
};
const shown = (load: WasteLoad) => load.pieces.map(p => load.pose(p)).filter(p => p !== null);

describe('násypka svozového vozu', () => {
  it('se zavřeným víkem není obsah vidět a před vyklopením nic nevypadne', () => {
    const load = filled();
    expect(shown(load)).toHaveLength(0);
    run(load, 0, 3);
    expect(load.fallen).toBe(0);
    expect(shown(load)).toHaveLength(load.pieces.length);
  });

  it.each(['paper', 'plastic', 'glass'] as const)('%s při zdvihu netrčí stěnami ani dnem nádoby', kind => {
    const model = new HopperModel(REAR), p = new THREE.Vector3();
    for (let seed = 1; seed < 12; seed++) {
      const load = new WasteLoad([], REAR);
      load.hang(() => wasteLoad(kind, seed));
      run(load, 0, 3);
      model.sync(load);
      const { binAngle } = binLiftPose({ phase: 'cycle', elapsed: 3 - STEP }), at = hungBin(binAngle, REAR);
      const toBin = new THREE.Matrix4().makeRotationX(binAngle).setPosition(0, at.y, at.z).invert();
      const pos = (model.root.getObjectByName('waste-load') as THREE.Mesh).geometry.attributes.position;
      // Nejtěsnější místo ze všech bodů; jednotlivá porovnání by test zbytečně zdržela.
      let wall = Infinity, low = Infinity;
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i).applyMatrix4(toBin);
        const inset = binInset(p.y);
        wall = Math.min(wall, 0.335 - inset - Math.abs(p.x), 0.295 - inset - Math.abs(p.z)); low = Math.min(low, p.y);
      }
      expect(wall).toBeGreaterThan(0);
      expect(low).toBeGreaterThan(0.11);
    }
  });

  it.each(['paper', 'plastic', 'glass'] as const)('%s celý dopadne do násypky dřív, než nádoba klesá', kind => {
    const load = filled(kind);
    run(load, 0, 6.5);
    expect(load.fallen).toBe(load.pieces.length);
    for (const p of shown(load)) {
      expect(Math.abs(p.x)).toBeLessThan(HOPPER.halfWidth);
      expect(p.y).toBeGreaterThan(HOPPER.floor);
      expect(p.y).toBeLessThan(HOPPER.sill + 0.05);
      expect(p.z).toBeGreaterThan(REAR + HOPPER.rear);
      expect(p.z).toBeLessThan(REAR + HOPPER.back);
    }
    // Žádný kus netrčí dnem ani zadní hranou, ani v rozích.
    const model = new HopperModel(REAR);
    model.sync(load);
    const at = (model.root.getObjectByName('waste-load') as THREE.Mesh).geometry.attributes.position;
    for (let i = 0; i < at.count; i++) {
      if (at.getY(i) < HOPPER.sill - 0.1) expect(at.getZ(i)).toBeGreaterThan(REAR - 0.8);
      expect(at.getY(i)).toBeGreaterThan(hopperFloor(at.getZ(i) - REAR) - 0.045);
    }
  });

  it('při přerušení zůstane zbytek v nádobě a druhý zdvih ho dosype', () => {
    const load = filled();
    run(load, 0, 4.3);
    for (let t = 0; t < 4; t += STEP) { load.tip({ phase: 'lower', elapsed: t, startAngle: 2.45, emptied: false }); load.update(STEP); }
    const part = load.fallen, all = load.pieces;
    expect(part).toBeGreaterThan(5);
    expect(part).toBeLessThan(all.length);
    load.release();
    load.hang(() => wasteLoad('paper', 8));
    expect(load.pieces).toBe(all);
    run(load, 0, 6.5);
    expect(load.fallen).toBe(all.length);
  });

  preparedTest('kusy se nikde nepřemístí skokem, ani při lisování', 1, function* () {
    const load = filled('plastic');
    let last = new Map<unknown, { y: number; z: number }>();
    const check = () => {
      const now = new Map<unknown, { y: number; z: number }>();
      for (const p of load.pieces) {
        const at = load.pose(p), was = last.get(p);
        if (!at) continue;
        if (was) expect(Math.hypot(at.y - was.y, at.z - was.z)).toBeLessThan(0.17);
        now.set(p, { y: at.y, z: at.z });
      }
      last = now;
    };
    run(load, 0, BIN_TIP_SECONDS, check);
    yield;
    load.release(); load.pack();
    for (let t = 0; t < PACK_SECONDS - 0.1; t += STEP) { load.update(STEP); check(); }
  });

  it('lis odpad přitlačí k vozu, vyveze do nástavby a skončí nahoře prázdný', () => {
    const load = filled();
    run(load, 0, BIN_TIP_SECONDS);
    load.release(); load.pack();
    for (let t = 0; t < 12; t += STEP) load.update(STEP);
    for (const p of shown(load)) expect(p.z).toBeGreaterThan(REAR + HOPPER.hinge);
    for (let t = 0; t < 5.8; t += STEP) load.update(STEP);
    for (const p of shown(load)) expect(p.y).toBeGreaterThan(1.95);
    for (let t = 0; t < 1; t += STEP) load.update(STEP);
    expect(load.packing).toBeNull();
    expect(load.pieces).toHaveLength(0);
    expect(packerPose(0)).toEqual(packerPose(PACK_SECONDS));
  });

  it('přitlačený papír neprosvítá deskou', () => {
    const load = filled(), model = new HopperModel(REAR);
    run(load, 0, BIN_TIP_SECONDS);
    load.release(); load.pack();
    for (let t = 0; t < 12.5; t += STEP) load.update(STEP);
    model.sync(load);
    const at = (model.root.getObjectByName('waste-load') as THREE.Mesh).geometry.attributes.position;
    let back = Infinity;
    for (let i = 0; i < at.count; i++) if (at.getY(i) > HOPPER.floor) back = Math.min(back, at.getZ(i));
    expect(back).toBeGreaterThan(REAR + HOPPER.hinge);
  });

  it('deska zůstane uvnitř násypky a nad dnem, nahoře nepřekáží víku', () => {
    for (let t = 0; t <= PACK_SECONDS; t += 0.05) {
      const { y, angle } = packerPose(t);
      expect(y - HOPPER.plate * Math.cos(angle)).toBeGreaterThan(HOPPER.floor);
      expect(HOPPER.hinge - HOPPER.plate * Math.sin(angle)).toBeGreaterThan(HOPPER.rear);
    }
    // Konec otevřeného víka (0,62 m od pantu) u vodorovné polohy desky.
    const { binAngle, lidAngle } = binLiftPose({ phase: 'cycle', elapsed: 5 }), at = hungBin(binAngle, REAR);
    const point = (y: number, z: number) => ({ y: at.y + y * Math.cos(binAngle) - z * Math.sin(binAngle), z: at.z + y * Math.sin(binAngle) + z * Math.cos(binAngle) });
    for (let u = 0; u <= 0.62; u += 0.02) {
      const p = point(0.99 + 0.04 - u * Math.sin(lidAngle), -0.3 + u * Math.cos(lidAngle));
      if (Math.abs(p.z - (REAR + HOPPER.hinge)) < 0.08) expect(p.y).toBeLessThan(packerPose(0).y - HOPPER.plate - 0.03);
      if (p.y < 1.97) expect(p.z).toBeLessThan(REAR + HOPPER.back);
    }
  });

  it('nádoba má zaoblený plášť s normálami ven, stojí na zemi a vejde se za hranu násypky', () => {
    const bin = collectionBin('glass'), body = (bin.children[0] as THREE.Mesh).geometry, lid = (bin.lid.children[0] as THREE.Mesh).geometry;
    const box = body.boundingBox!;
    expect(box.min.y).toBeGreaterThan(-0.001);
    expect(box.min.y).toBeLessThan(0.005);
    expect(hungBin(0, REAR).z + box.max.z).toBeLessThan(REAR - HOPPER_OVERHANG);
    expect((body.index!.count + lid.index!.count) / 3).toBeLessThan(900);
    // Strany trojúhelníků souhlasí s normálami, jinak by plášť zmizel.
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    for (const g of [body, lid]) for (let i = 0; i < g.index!.count; i += 3) {
      const [p, q, r] = [0, 1, 2].map(k => g.index!.getX(i + k));
      a.fromBufferAttribute(g.attributes.position, p); b.fromBufferAttribute(g.attributes.position, q).sub(a); c.fromBufferAttribute(g.attributes.position, r).sub(a);
      if (b.cross(c).length() < 1e-7) continue;
      expect(b.dot(n.fromBufferAttribute(g.attributes.normal, p))).toBeGreaterThan(0);
    }
    disposeCollectionBin(bin);
  });

  it('zavěšená nádoba stojí za hranou násypky', () => {
    const at = hungBin(0, REAR);
    expect(at.z + 0.3).toBeLessThan(REAR - HOPPER_OVERHANG + 0.02);
    expect(at.y).toBeCloseTo(0.1, 5);
  });

  it('model má nejvýš čtyři kreslené díly, rozumný počet trojúhelníků a po odvozu prázdnou násypku', () => {
    const model = new HopperModel(REAR), load = filled('glass');
    run(load, 0, 5);
    model.sync(load);
    let meshes = 0, tris = 0;
    model.root.traverse(o => { if (o instanceof THREE.Mesh) { meshes++; tris += (o.geometry.index?.count ?? 0) / 3; } });
    expect(meshes).toBe(4);
    expect(tris).toBeLessThan(4500);
    const waste = model.root.getObjectByName('waste-load') as THREE.Mesh;
    const pos = waste.geometry.attributes.position, sphere = waste.geometry.boundingSphere!;
    for (let i = 0; i < pos.count; i++) expect(sphere.center.distanceTo(new THREE.Vector3().fromBufferAttribute(pos, i))).toBeLessThan(sphere.radius);
    load.release(); load.pack(); load.update(PACK_SECONDS);
    model.sync(load);
    expect(model.root.getObjectByName('waste-load')).toBeUndefined();
    model.dispose();
  });
});
