// Podrobný vůz lanovky v Ultra: stejný obrys, podlahy a dveře jako u běžného modelu, nic neprochází podlahou.
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { FUNICULAR, funicularBay, funicularDoorGeometry, funicularGeometry, funicularRoof } from '../../src/transit/models';
import { funicularBody, funicularGlass, funicularLeaf, funicularUnder } from '../../src/vehicles/ultra/funicular';
import { triCount } from '../../src/vehicles/colorGeo';
import { readFileSync } from 'node:fs';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Polyline } from '../../src/core/util';
import { sampleHeight } from '../../src/world/heightfield';
import { funicularChassisGeometry } from '../../src/transit/models';
import { funicularSeat } from '../../src/transit/funicularDutyLogic';

const box = (g: THREE.BufferGeometry) => new THREE.Box3().setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute);

it('skříň drží rozměry běžného vozu a neobsahuje neplatné body', () => {
  const fine = funicularBody(), a = box(fine), b = box(funicularGeometry(0));
  expect([...fine.attributes.position.array].every(Number.isFinite)).toBe(true);
  expect(Math.abs(a.max.x - b.max.x)).toBeLessThan(0.05);
  expect(Math.abs(a.max.z - b.max.z)).toBeLessThan(0.2); expect(Math.abs(a.min.z - b.min.z)).toBeLessThan(0.2);
  expect(Math.abs(a.max.y - b.max.y)).toBeLessThan(0.2);
  expect(triCount(fine)).toBeLessThan(70000);
});

it('v každém oddílu je podlaha ve stejné výšce, kde stojí cestující', () => {
  const mesh = new THREE.Mesh(funicularBody(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster();
  for (let i = 0; i < 4; i++) {
    const { z, floor } = funicularBay(i);
    for (const x of [-0.62, 0.62]) for (const dz of [0, 0.4]) {
      ray.set(new THREE.Vector3(x, floor + 0.6, z + dz), new THREE.Vector3(0, -1, 0));
      expect(ray.intersectObject(mesh)[0]?.point.y, `oddíl ${i}`).toBeCloseTo(floor, 2);
    }
  }
});

it('dveře zakryjí stejný otvor a skla leží pod střechou', () => {
  for (const leaf of [-1, 1] as const) {
    const a = box(funicularLeaf(leaf).frame), b = box(funicularDoorGeometry(leaf));
    for (const axis of ['y', 'z'] as const) { expect(Math.abs(a.min[axis] - b.min[axis])).toBeLessThan(0.05); expect(Math.abs(a.max[axis] - b.max[axis])).toBeLessThan(0.05); }
  }
  const p = funicularGlass().attributes.position;
  for (let i = 0; i < p.count; i++) expect(p.getY(i)).toBeLessThan(funicularRoof(p.getZ(i)));
});

it.each([['Ultra', funicularUnder], ['běžný', funicularChassisGeometry]] as const)('podvozek (%s) nevyčnívá nad podlahu ani schody', (_, under) => {
  const g = under().rotateX(Math.atan(FUNICULAR.step / 3)).translate(0, 1.1, 0), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i), y = p.getY(i), bay = Math.floor((6 - z) / 3);
    if (Math.abs(z) > 5.9 || bay < 0 || bay > 3) continue;
    const { floor } = funicularBay(bay), into = z - (6 - (bay + 1) * 3), step = bay < 3 && into < 0.6 ? 3 - Math.floor(into / 0.2) : 0;
    expect(y, `z ${z.toFixed(2)}`).toBeLessThan(floor + step * FUNICULAR.step / 4 + 0.001);
  }
});

it('kola podvozku Ultra stojí na koleji', () => { expect(Math.abs(box(funicularUnder()).min.y)).toBeLessThan(0.06); });

it('na celé trati neprojde podlahou terén a vůz se nakloní nejvýš o 11°', () => {
  const raw = readFileSync('public/data/terrain.bin'), terrain = decodeTerrain(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const routes = JSON.parse(readFileSync('public/data/transit.json', 'utf8')).routes as { mode: string; variants: { shape: number[]; stops: { name: string }[] }[] }[];
  const track = new Polyline(routes.find((r) => r.mode === 'funicular')!.variants.find((v) => v.stops[0].name === 'Újezd')!.shape);
  let tilt = 0, worst = -9;
  for (let s = 6; s <= track.length - 6; s += 2) {
    const [x, z, h] = track.sample(s), ground = (d: number, side = 0) => sampleHeight(terrain, x - Math.sin(h) * d + Math.cos(h) * side, z - Math.cos(h) * d - Math.sin(h) * side);
    const { y, pitch } = funicularSeat(ground), lean = pitch - FUNICULAR.angle;
    tilt = Math.max(tilt, Math.abs(lean));
    for (let i = 0; i < 4; i++) for (const dz of [-1.4, 0, 1.4]) for (const x of [-1, 0, 1]) {
      const bay = funicularBay(i), p = new THREE.Vector3(x, bay.floor - 1.1, bay.z + dz).applyAxisAngle(new THREE.Vector3(1, 0, 0), lean);
      worst = Math.max(worst, ground(p.z, -x) - (y + p.y));
    }
  }
  expect(worst).toBeLessThan(0.02);
  expect(tilt * 180 / Math.PI).toBeLessThan(11);
});
