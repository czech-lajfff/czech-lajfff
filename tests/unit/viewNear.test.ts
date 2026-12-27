import { preparedTest } from '../lib/preparedTest';
// Volný pohled z výšky (dron, balon, úvodní průlet): blízká rovina 1 m jen tam, kde kamera nemá nic blízko.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { AirportSystem } from '../../src/airport/AirportSystem';
import { CABIN_NEAR, NEAR, OPEN_NEAR, OPEN_VIEW, openView } from '../../src/airport/viewNear';
import { Collision } from '../../src/world/Collision';
import { modelBox } from '../../src/world/modelBox';
import { TOWERS } from '../../src/world/landmarkRules';
import { TOWER_MODELS, TowerKit } from '../../src/world/towerModels';
import { CASTLE_ULTRA } from '../../src/world/castle/castlePlan';
import { CATHEDRAL_BOXES } from '../../src/world/castle/cathedralPlan';
import { cathedral } from '../../src/world/ultra/landmarks/cathedral';
import { Mason } from '../../src/world/ultra/landmarks/mason';
import { mirrorCamera } from '../../src/world/ultra/water/RiverMirror';

/** rovina ve výšce 10 m, mostovka 60 m nad x > 500, dům s obvodem 0–20 m a střechou v 50 m */
function city(): Collision {
  const terrain = { heightAt: () => 10, minX: -1000, minZ: -1000, maxX: 1000, maxZ: 1000, size: 2000 };
  const c = Object.create(Collision.prototype) as Collision;
  const wall = (ax: number, az: number, bx: number, bz: number) => ({ ax, az, bx, bz, base: 10, top: 50 });
  Object.assign(c, { terrain, bridges: { deckAt: (x: number) => (x > 500 ? 60 : null) }, minX: -1000, minZ: -1000, nx: 125, grid: new Map(), modelBoxes: new Map(),
    buildingSurfaceAt: (x: number, z: number) => (x > 0 && x < 20 && z > 0 && z < 20 ? 50 : undefined) });
  for (const s of [wall(0, 0, 20, 0), wall(20, 0, 20, 20), wall(20, 20, 0, 20), wall(0, 20, 0, 0)]) c.addSeg(s as never);
  return c;
}
const far = { x: -300, y: 11, z: -300 }, at = (x: number, y: number, z = 10) => ({ x, y, z });

it('nad zemí, stromy a střechami je pohled volný, u stěny, střechy a na mostě ne', () => {
  const c = city();
  expect(openView(at(-100, 60), far, c, false)).toBe(true);
  expect(openView(at(-100, 45), far, c, false)).toBe(false);
  expect(openView(at(10, 60), far, c, false)).toBe(true);
  expect(openView(at(10, 53), far, c, false)).toBe(false);
  // vedle stěny vysokého domu, i když je pod kamerou jen zem
  expect(openView(at(-3, 50), far, c, true)).toBe(false);
  expect(openView(at(600, 70), far, c, false)).toBe(false);
  expect(openView(at(600, 105), far, c, false)).toBe(true);
});

it('vlastní postava, koš balonu a zábradlí vyhlídky blízko kamery drží běžnou rovinu', () => {
  const c = city(), eye = at(-100, 90);
  expect(openView(eye, { x: -100, y: 88.4, z: 10 }, c, true)).toBe(false);
  expect(openView(eye, { x: -110, y: 85, z: 10 }, c, true)).toBe(false);
  expect(openView(eye, { x: -134, y: 80, z: 10 }, c, false)).toBe(true);
});

it('přímo nad obalem balonu platí běžná rovina, dokud roh blízkého obdélníku nemine vršek 22 m nad košem', () => {
  const c = city(), basket = { x: -100, y: 100, z: 10 };
  for (const [d, open] of [[22.5, true], [23.9, true], [26.5, false]] as const) expect(openView(at(-100, 100 + d), basket, c, open), String(d)).toBe(false);
  expect(openView(at(-100, 124.5), basket, c, true)).toBe(true);
  // nejnižší místo, kde 1 m platí: do obalu zbývá víc než 1,6 m
  expect(OPEN_VIEW.airborne[1] - 22).toBeGreaterThan(1.6);
});

it('u věže památky nad její kolizí platí běžná rovina, vedle ní a nad ní volný pohled', () => {
  const c = city(), site = TOWERS.find((t) => t.key === 'powder')!, k = new TowerKit(), [x, z] = [-400, 300];
  TOWER_MODELS.powder(k);
  const box = modelBox(k.group, x, 10, z, site.a), wall = Math.max(...k.walls.map((w) => w.top));
  // helmice ční desítky metrů nad kolizí: bez obálky by kamera u ní dostala 1 m
  expect(box.top - 10).toBeGreaterThan(wall + 30);
  const eye = { x: x + 1, y: 60, z }, body = { x: 300, y: 11, z: 300 };
  expect(openView(eye, body, c, false)).toBe(true);
  c.modelBoxes.set('powder', box);
  expect(openView(eye, body, c, false)).toBe(false);
  expect(openView({ x, y: box.top + 3, z }, body, c, true)).toBe(false);
  expect(openView({ x, y: box.top + 7, z }, body, c, false)).toBe(true);
  // roh natočené obálky: podél osy modelu dál, než je polovina šířky a mezera
  const side = (d: number) => ({ x: x + Math.cos(site.a) * (box.x1 + d), y: 60, z: z + Math.sin(site.a) * (box.x1 + d) });
  expect(openView(side(3), body, c, true)).toBe(false);
  expect(openView(side(7), body, c, false)).toBe(true);
});

it('kamera na dlouhém rameni za chodcem, autem nebo postavou na střeše zůstává na běžné rovině', () => {
  const c = city();
  expect(openView(at(-100, 65), { x: -120, y: 11, z: 10 }, c, true)).toBe(false);
  expect(openView(at(10, 90), { x: 10, y: 51, z: 10 }, c, true)).toBe(false);
  expect(openView(at(-100, 85), { x: -100, y: 11, z: 10 }, c, false)).toBe(true);
});

it('na hranici se rovina nepřepíná každý snímek', () => {
  const c = city();
  for (const place of [(d: number) => at(-100, 10 + OPEN_VIEW.height[0] + d), (d: number) => at(-OPEN_VIEW.gap[0] - d, 51)]) {
    let open = false, turns = 0;
    for (let i = 0; i < 200; i++) {
      const next = openView(place(i % 2 ? 0.5 : -0.5), far, c, open);
      if (next !== open) turns++;
      open = next;
    }
    expect(open).toBe(true);
    expect(turns).toBe(1);
  }
});

it('kamera dostane 1 m, kabina má přednost a zrcadlení řeky rovinu převezme', () => {
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, NEAR, 5000), rig = { firstPersonSeat: false, fromEyes: false, target: new THREE.Vector3(-100, 90, 10), firstPersonOffset: new THREE.Vector3() };
  const player = { mode: 'foot', pos: far, avatar: { firstPersonArms: false } };
  const air = { region: { state: 'idle' }, vehicles: { current: null, pilotNear: (): number | null => null }, ctx: { player, rig, collision: city() } };
  const adjust = (): number => { AirportSystem.prototype.adjustView.call(air as never, new THREE.Fog('#fff', 300, 3000), camera); return camera.near; };
  camera.position.set(-100, 90, 10);
  expect(adjust()).toBe(OPEN_NEAR);
  camera.updateMatrixWorld();
  const mirror = new THREE.PerspectiveCamera();
  mirrorCamera(camera, 0, mirror);
  expect(mirror.near).toBe(OPEN_NEAR);
  expect(mirror.projectionMatrix.elements[14]).toBe(camera.projectionMatrix.elements[14]);
  player.avatar.firstPersonArms = true;
  expect(adjust()).toBe(CABIN_NEAR);
  // z místa pilota určuje rovinu letadlo
  air.vehicles.pilotNear = () => 0.6;
  expect(adjust()).toBe(0.6);
  air.vehicles.pilotNear = () => null;
  player.avatar.firstPersonArms = false;
  camera.position.y = 30;
  expect(adjust()).toBe(NEAR);
});

preparedTest('obálky katedrály obsáhnou věnec kaplí, opěráky i fiály podoby v Ultra', 1, function* () {
  const m = new Mason(0), [cu, cv] = CASTLE_ULTRA.hradKatedrala.c;
  cathedral(m);
  yield;
  const { base, fine } = m.pack();
  let worst = -Infinity, points = 0;
  for (const g of [base, fine]) if (g) for (let i = 0; i < g.position.length; i += 3, points++) {
    const u = g.position[i] + cu, y = g.position[i + 1], v = g.position[i + 2] + cv;
    worst = Math.max(worst, Math.min(...CATHEDRAL_BOXES.map((b) => Math.max(b.x0 - u, u - b.x1, b.z0 - v, v - b.z1, y - b.top))));
  }
  expect(points).toBeGreaterThan(10_000);
  // kamera drží od obálky aspoň 4 m, půlmetrový chrlič nebo kytka tedy nevadí
  expect(worst).toBeLessThan(0.5);
});
