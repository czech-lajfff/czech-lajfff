import { Group, Scene, Vector2, Vector3 } from 'three';
import { Fires } from '../../src/effects/fire';
import { facadeFirePlan, parterOpenings } from '../../src/world/facade';
import { expect, it } from 'vitest';
import { extinguish, spreadRadius, trajectory } from '../../src/effects/hose';

it('silnější oheň zasáhne širší plochu, proud mimo ni nehasí', () => {
  expect(spreadRadius(1, 0)).toBeLessThan(spreadRadius(1, 2));
  expect(spreadRadius(1, 4)).toBe(spreadRadius(1, 20));
  expect(spreadRadius(1)).toBeGreaterThan(spreadRadius(0.2));
  expect(extinguish(1, 3, 10)).toBe(1);
  expect(extinguish(1, 1, 1)).toBeGreaterThan(extinguish(1, 0, 1));
  expect(extinguish(1, 0, 10)).toBe(0);
});

it('zásah sleduje balistickou dráhu a zastaví se o svah', () => {
  const from = { x: 0, y: 1.7, z: 0 },
    target = { x: 12, y: 0, z: 0 };
  const path = trajectory(from, target, () => 0);
  expect(path.impact?.x).toBeCloseTo(12, 2);
  expect(trajectory(from, target, (x) => x * 0.12).impact!.x).toBeLessThan(12);
});

it('u zásahu fasády skončí proud v okně nad terénem', () => {
  const from = { x: 0, y: 1.7, z: 0 }, target = { x: 0, y: 6, z: -8 };
  const path = trajectory(from, target, () => 0, true);
  expect(path.impact).toEqual(target);
  expect(path.flight).toBeCloseTo(8 / 17);
});

it('při přesměrování doběhne starý proud; průběžné míření neodkládá dolet nového', () => {
  const f = new Fires(new Scene(), () => 0, () => 20, () => {});
  f.start(17, 0);
  const from = { x: 0, y: 1.7, z: 0 }, wind = new Vector2();
  f.aim(from, { x: 3, y: 0, z: 0 });
  f.update(3, wind, 0, 0);
  for (let i = 0; i < 10; i++) {
    f.aim(from, { x: 17 + .01*i, y: 0, z: 0 });
    f.update(.1, wind, 0, 0);
    expect(f.intensity).toBeCloseTo(1, 10);
  }
  f.release();
  f.update(.5, wind, 0, 0);
  expect(f.intensity).toBeLessThan(.8);
});

it('poslední zbytek vody emituje proud jen po zaplacenou dobu', () => {
  const f = new Fires(new Scene(), () => 0, () => 20, () => {});
  f.start(3, 0);
  f.aim({ x: 0, y: 1.7, z: 0 }, { x: 3, y: 0, z: 0 }, .1);
  f.update(1, new Vector2(), 0, 0);
  const afterLastFlow = f.intensity;
  expect(afterLastFlow).toBeLessThan(1);
  f.release();
  f.update(1, new Vector2(), 0, 0);
  expect(f.intensity).toBe(afterLastFlow);
});

it('zdroj požáru zůstává na kotvě motoru, i když se vůz posune', () => {
  const scene = new Scene(), car = new Group();
  scene.add(car);
  car.position.set(10, 2, 20);
  car.rotation.y = Math.PI / 2;
  const f = new Fires(scene, () => 0, () => 20, () => {});
  const anchor = { x: 0, y: 0.9, z: 1.75 };
  f.startAttached(car, anchor);
  const expected = car.localToWorld(new Vector3(anchor.x, anchor.y, anchor.z));
  const flame = (f as unknown as { fire: { mesh: { position: Vector3 } } }).fire.mesh;
  expect(flame.position.distanceTo(expected)).toBeLessThan(1e-6);
  expect(f.light?.x).toBeCloseTo(expected.x);
  expect(f.light?.z).toBeCloseTo(expected.z);

  car.position.x += 3;
  f.update(0.1, new Vector2(), 0, 0);
  const moved = car.localToWorld(new Vector3(anchor.x, anchor.y, anchor.z));
  expect(flame.position.distanceTo(moved)).toBeLessThan(1e-6);
  expect(f.light?.x).toBeCloseTo(moved.x);
  expect(f.light?.z).toBeCloseTo(moved.z);
});

it('oheň v autě míří podle vozu, svítí slaběji než volný a další zdroj už autem není', () => {
  const scene = new Scene(), car = new Group();
  scene.add(car);
  car.rotation.y = Math.PI / 2;
  const f = new Fires(scene, () => 0, () => 20, () => {});
  const u = (f as unknown as { fire: { u: { car: { value: { x: number; y: number; z: number; w: number } } } } }).fire.u.car.value;
  f.start(0, 0);
  const open = f.light!.power;
  // bez připojeného vozu nemá oheň v autě smysl
  f.setCar(0.9, 0.6);
  expect(u.z).toBe(0);
  f.startAttached(car, { x: 0, y: 0.9, z: 1.7 });
  f.setCar(0.9, 0.6);
  expect([u.x, u.y, u.z, u.w].map(v => +v.toFixed(6))).toEqual([1, 0, 0.9, 0.6]);
  expect(f.light!.power).toBeLessThan(open);
  car.rotation.y = 0;
  f.update(0.1, new Vector2(), 0, 0);
  expect([u.x, u.y].map(v => Math.abs(+v.toFixed(6)))).toEqual([0, 1]);
  f.startAttached(car, { x: 0, y: 0, z: 0 }, 0.45);
  expect(u.z).toBe(0);
});

it('vstup pro evakuaci leží v portálu zvoleného uličního průčelí', () => {
  const plan = facadeFirePlan({ id: 1, p: [0, 0, 20, 0, 20, 10, 0, 10], h: 12 }, 2, 14, { x: 10, z: -8 });
  if (!plan?.entry) throw new Error('Dům nemá uliční vstup pro evakuaci.');
  const entry = plan.entry;
  expect(entry.y).toBe(2);
  expect(entry.z).toBeCloseTo(0);
  expect(plan.normal.z).toBeCloseTo(-1);
  expect(parterOpenings(20, false).some(opening => opening.y0 === 0
    && Math.abs(entry.x - (opening.u0 + opening.u1) * 0.5) < 0.001)).toBe(true);
});
