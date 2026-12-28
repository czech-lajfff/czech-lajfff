// Kola a pneumatiky na nakresleném povrchu (src/roads/drawnSurface.ts, src/vehicles/wheelGround.ts).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DrawnSurface } from '../../src/roads/drawnSurface';
import { carriageLift, KIND } from '../../src/roads/roadGeometry';
import { SIDEWALK_LIFT } from '../../src/roads/surfaceLevels';
import { PARK_MAX_TILT, poseLift, resetPose, seatOnWheels, wheelPose } from '../../src/vehicles/wheelGround';
import { parkedSupport } from '../../src/vehicles/StreetParking';
import { wheelSpots } from '../../src/vehicles/carGeometry';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { bikeModel, cargoBikeModel, scooterModel } from '../../src/vehicles/models';

type H = (x: number, z: number) => number;
/** pás x0–x1, z0–z1 se zvednutím nad terénem */
function strip(x0: number, x1: number, z0: number, z1: number, y: H, kind = KIND.carriage) {
  const p = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  return { position: p.flatMap(([x, z]) => [x, y(x, z), z]), road: p.flatMap(() => [0, 0, 3, kind << 8]), index: [0, 2, 1, 0, 3, 2] };
}
const slope: H = (x, z) => 200 + 0.08 * z + 0.02 * x;
const lift = carriageLift('primary'), road: H = (x, z) => slope(x, z) + lift;

const bikes = { elektrokolo: bikeModel('#0a0'), 'nákladní kolo': cargoBikeModel('#555'), koloběžka: scooterModel('#e70') };

describe('výška nakresleného povrchu', () => {
  it('vrací plochu pásu, pod nátěrem vozovku, mimo pás terén', () => {
    const s = new DrawnSurface();
    s.set('0,0', [strip(-3, 3, -40, 40, road), strip(-3, 3, 5, 8, (x, z) => road(x, z) + 0.02, KIND.zebra),
      strip(3, 5, -40, 40, (x, z) => road(x, z) + SIDEWALK_LIFT, KIND.sidewalk)] as never);
    expect(s.at(1, 0, slope(1, 0))).toBeCloseTo(road(1, 0), 6);
    expect(s.at(1, 6, slope(1, 6))).toBeCloseTo(road(1, 6), 6);
    expect(s.at(4, 0, slope(4, 0))).toBeCloseTo(road(4, 0) + SIDEWALK_LIFT, 6);
    expect(s.at(9, 0, slope(9, 0))).toBe(slope(9, 0));
    // kolize, které už plochu silnice vracejí, výšku nezdvojí
    expect(s.at(1, 0, road(1, 0))).toBeCloseTo(road(1, 0), 6);
  });

  it('nesáhne na silnici pod mostem ani nad tunelem a po uvolnění dlaždice zmizí', () => {
    const s = new DrawnSurface();
    s.set('0,0', [strip(-3, 3, -40, 40, road)]);
    expect(s.at(0, 0, 206)).toBe(206);
    expect(s.at(0, 0, 195)).toBe(195);
    const v = s.version;
    s.remove('0,0');
    expect(s.at(0, 0, slope(0, 0))).toBe(slope(0, 0));
    expect(s.version).toBeGreaterThan(v);
  });
});

describe('posazení na kola', () => {
  const surface = new DrawnSurface();
  surface.set('0,0', [strip(-3, 3, -40, 40, road)]);

  for (const [name, model] of Object.entries(bikes)) it(`${name}: pneumatiky nejvýš 1 cm od vozovky, i ve svahu`, () => {
    const root = model.root, base = model.halfBase!;
    for (const h of [0, 0.7, Math.PI / 2, 2.6, Math.PI]) {
      const y = slope(0.4, 2), p = seatOnWheels(wheelPose(), 0.4, y, 2, h, base, 0, slope, surface);
      root.position.set(0.4, y + p.dy, 2); root.rotation.set(p.pitch, h, 0, 'YXZ'); root.updateMatrixWorld(true);
      for (const w of model.wheels) {
        const a = (w as THREE.Mesh).geometry.getAttribute('position'), v = new THREE.Vector3();
        let gap = Infinity;
        for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(w.matrixWorld); gap = Math.min(gap, v.y - road(v.x, v.z)); }
        expect(Math.abs(gap)).toBeLessThan(0.01);
      }
    }
  });

  it('auta: spodek každé pneumatiky nejvýš 1 cm od vozovky, pod kterou se nemění rovina', () => {
    for (const spec of Object.values(BODY_SPECS)) for (const h of [0, 0.7, Math.PI / 2]) {
      const p = seatOnWheels(wheelPose(), 0, slope(0, 0), 0, h, spec.axleZ, spec.track, slope, surface);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(0, slope(0, 0) + p.dy, 0),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), h).multiply(p.q), new THREE.Vector3(1, 1, 1));
      for (const [x, z] of wheelSpots(spec).slice(0, 4)) { const v = new THREE.Vector3(x, 0, z).applyMatrix4(m); expect(Math.abs(v.y - road(v.x, v.z))).toBeLessThan(0.01); }
    }
  });

  it('auto napůl na obrubníku se nakloní, výška kolizí zůstane', () => {
    const s = new DrawnSurface(); s.set('0,0', [strip(0, 3, -9, 9, () => 0.17, KIND.sidewalk)]);
    const p = seatOnWheels(wheelPose(), 0, 0, 0, 0, 1.35, 0.76, () => 0, s);
    expect(p.dy).toBeCloseTo(0.085, 3);
    expect(p.roll).toBeCloseTo(Math.atan(0.17 / 1.52), 3);
  });

  it('na obrubník vyjede plynule, stojící vozidlo se nehýbe', () => {
    const p = wheelPose(), flat: H = () => 0, s = new DrawnSurface();
    s.set('0,0', [strip(-3, 3, 0, 20, () => 0.17, KIND.sidewalk)]);
    let last = seatOnWheels(p, 0, 0, -3, 0, 0.55, 0, flat, s).dy, step = 0;
    expect(last).toBe(0);
    for (let z = -3; z < 5; z += 0.07) { const { dy } = seatOnWheels(p, 0, 0, z, 0, 0.55, 0, flat, s); step = Math.max(step, Math.abs(dy - last)); last = dy; }
    expect(step).toBeLessThan(0.03);
    expect(last).toBeGreaterThan(0.165);
    const before = p.dy;
    for (let i = 0; i < 50; i++) seatOnWheels(p, p.x, 0, p.z, 0, 0.55, 0, flat, s);
    expect(p.dy).toBe(before);
  });

  it('když se silnice načte až pod stojícím vozidlem, dosedne na ni hned', () => {
    const s = new DrawnSurface(), p = seatOnWheels(wheelPose(), 0, slope(0, 0), 0, 0, 1.4, 0.75, slope, s);
    expect(p.dy).toBeCloseTo(0, 6);
    s.set('0,0', [strip(-3, 3, -40, 40, road)]);
    expect(seatOnWheels(p, 0, slope(0, 0), 0, 0, 1.4, 0.75, slope, s).dy).toBeCloseTo(lift, 6);
  });
});

it('značka pásů v obdélníku se změní i s pásem sousední dlaždice, vzdálený pás ji nemění', () => {
  const surface = new DrawnSurface(), quad = (x: number) => [{ position: [x, 0.1, 0, x, 0.1, 10, x + 10, 0.1, 0], road: new Array(12).fill(0), index: [0, 1, 2] }];
  surface.set('vlastní', quad(0));
  const own = surface.stamp(-3, -3, 13, 13);
  surface.set('daleká', quad(800));
  expect(surface.stamp(-3, -3, 13, 13)).toBe(own);
  surface.set('sousední', quad(12));
  const both = surface.stamp(-3, -3, 13, 13);
  expect(both).not.toBe(own);
  surface.remove('sousední');
  expect(surface.stamp(-3, -3, 13, 13)).toBe(own);
});

it('místo ve voze drží na nakloněné karoserii, po převzetí fyzikou se posazení vynuluje', () => {
  const p = wheelPose();
  seatOnWheels(p, 0, 0, 0, 0, 1.4, 0.75, (x, z) => 0.06 * z + 0.02 * x, { at: (_x, _z, g) => g, version: 1 });
  for (const [x, z] of [[0.4, -1.2], [-0.4, 0.5], [0, 4]]) {
    expect(poseLift(p, x, z)).toBeCloseTo(new THREE.Vector3(x, 0, z).applyQuaternion(p.q).y + p.dy, 2);
    expect(poseLift(p, x, z)).toBeCloseTo(0.06 * z + 0.02 * x, 2);
  }
  resetPose(p);
  expect([p.dy, p.pitch, p.roll, p.q.w]).toEqual([0, 0, 0, 1]);
});

it('ve strmém svahu po směru i napříč sedí převzaté auto stejně jako zaparkované', () => {
  const spec = BODY_SPECS.sedan, surface = { at: (_x: number, _z: number, g: number) => g, version: 1 };
  for (const ground of [(_x: number, z: number) => 0.5 * z, (x: number) => 0.5 * x]) for (const h of [0, Math.PI / 2]) {
    const parked = parkedSupport(ground, 0, 0, h, spec);
    const p = seatOnWheels(wheelPose(), 0, parked.y, 0, h, spec.axleZ, spec.track, ground, surface, Math.atan(PARK_MAX_TILT));
    expect(p.pitch).toBeCloseTo(parked.pitch, 6);
    expect(p.roll).toBeCloseTo(parked.roll, 6);
  }
});
