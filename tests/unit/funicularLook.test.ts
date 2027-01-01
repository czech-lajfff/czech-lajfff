// Vlastní podoba vozu lanovky (#1805): prostá okna od výšky parapetu, plná střecha a meze trojúhelníků dnešního vozu.
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { FUNICULAR, FUNICULAR_LOOK, SIGN_POS, funicularBay, funicularChassisGeometry, funicularDoorGeometry, funicularGeometry, funicularRoof, funicularWindowGeometry } from '../../src/transit/models';
import { funicularBody, funicularGlass, funicularLamps, funicularLeaf, funicularUnder } from '../../src/vehicles/ultra/funicular';

const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;

it('trojúhelníků není víc než v dřívější podobě', () => {
  for (const [g, max] of [
    [funicularGeometry(0), 556], [funicularGeometry(1), 96], [funicularChassisGeometry(), 36], [funicularWindowGeometry(), 52],
    [funicularDoorGeometry(-1), 48], [funicularDoorGeometry(1), 48], [funicularBody(), 57388], [funicularGlass(), 480], [funicularLamps(), 96],
    [funicularUnder(), 9216], [funicularLeaf(-1).frame, 11168], [funicularLeaf(1).frame, 11168], [funicularLeaf(1).glass, 144],
  ] as const) expect(tris(g)).toBeLessThanOrEqual(max);
});

it.each([['běžný', funicularWindowGeometry], ['Ultra', funicularGlass]] as const)('%s vůz: boční okna začínají nejméně 0,7 m nad podlahou a nad dveřní výškou sklo není', (_, make) => {
  const p = make().attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getX(i)) < FUNICULAR.width / 2 - 0.05) continue; // čela a zábrany uvnitř
    const bay = Math.min(3, Math.max(0, Math.floor((6 - p.getZ(i)) / 3))), { floor } = funicularBay(bay), h = p.getY(i) - floor;
    expect(h).toBeGreaterThanOrEqual(0.7 - 1e-3);
    expect(h).toBeLessThanOrEqual(FUNICULAR.ceiling + 1e-3);
  }
});

it('čelní okno nesahá od podlahy ke střeše', () => {
  for (const make of [funicularWindowGeometry, funicularGlass]) {
    const p = make().attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(Math.abs(p.getZ(i)) - 6) > 0.05 || Math.abs(p.getX(i)) > FUNICULAR_LOOK.endHalf + 1e-3) continue;
      const { floor } = funicularBay(p.getZ(i) > 0 ? 0 : 3);
      expect(p.getY(i) - floor).toBeGreaterThanOrEqual(1);
      expect(funicularRoof(p.getZ(i)) - p.getY(i)).toBeGreaterThan(0.2);
    }
  }
});

it.each([['běžný', () => funicularGeometry(0)], ['Ultra', funicularBody]] as const)('%s vůz: nad okny je z boku plná stěna', (_, make) => {
  const mesh = new THREE.Mesh(make(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster();
  for (let i = 0; i < 4; i++) {
    const { z, floor } = funicularBay(i);
    for (const dz of [-1, 0, 1]) {
      const at = z + dz, y = (floor + FUNICULAR.ceiling + funicularRoof(at) - 0.1) / 2;
      if (y <= floor + FUNICULAR.ceiling + 0.01) continue;
      ray.set(new THREE.Vector3(3, y, at), new THREE.Vector3(-1, 0, 0));
      expect(ray.intersectObject(mesh)[0]?.point.x, `oddíl ${i}, z ${at}`).toBeGreaterThan(FUNICULAR.width / 2 - 0.1);
    }
  }
});

it('vzdálená podoba má oddělená okna a za čelním oknem plnou stěnu kolem', () => {
  const mesh = new THREE.Mesh(funicularGeometry(1), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster();
  const colour = mesh.geometry.attributes.color as THREE.BufferAttribute;
  const hit = (from: THREE.Vector3, dir: THREE.Vector3) => {
    ray.set(from, dir);
    const h = ray.intersectObject(mesh)[0]!;
    return new THREE.Color().fromBufferAttribute(colour, h.face!.a).getHexString();
  };
  const side = (z: number, y: number) => hit(new THREE.Vector3(3, y, z), new THREE.Vector3(-1, 0, 0));
  const front = (x: number, y: number) => hit(new THREE.Vector3(x, y, 9), new THREE.Vector3(0, 0, -1));
  const { z, floor } = funicularBay(1), y = floor + 1.4;
  const glass = side(z + FUNICULAR_LOOK.pane, y);
  expect(side(z - FUNICULAR_LOOK.pane, y)).toBe(glass);
  for (const between of [z, z + 1.5, z - 1.5]) expect(side(between, y)).not.toBe(glass);
  const bottom = funicularBay(0).floor;
  expect(front(0.05, bottom + 1.5)).toBe(glass);
  expect(front(FUNICULAR_LOOK.endHalf + 0.1, bottom + 1.5)).not.toBe(glass);
  expect(front(0.05, bottom + 0.8)).not.toBe(glass);
  expect(front(0.05, bottom + 2.2)).not.toBe(glass);
});

it('cedule linky je celá před čelem vozu', () => {
  const [y, z] = SIGN_POS.funicular;
  const mesh = new THREE.Mesh(funicularGeometry(0), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster();
  for (const x of [-0.55, 0, 0.55]) for (const dy of [-0.2, 0, 0.2]) {
    ray.set(new THREE.Vector3(x, y + dy, 9), new THREE.Vector3(0, 0, -1));
    expect(ray.intersectObject(mesh)[0]?.point.z ?? -Infinity, `${x}, ${y + dy}`).toBeLessThan(z);
  }
});
