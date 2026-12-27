// Plné kabiny pracovních vozů v Ultra: řidič sedí uvnitř, vidí ven a původní model do kabiny nezasahuje.
import { carInfo } from './carInfo';
import { preparedTest } from '../lib/preparedTest';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MAINTENANCE_KINDS } from '../../src/activities/maintenanceLogic';
import { carBatchOpaqueGeometry } from '../../src/vehicles/carBatch';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { clipFront } from '../../src/vehicles/clipGeometry';
import { maintenanceGeometry } from '../../src/vehicles/maintenanceModel';
import { towChassis } from '../../src/vehicles/towModel';
import { MAT } from '../../src/vehicles/ultra/parts';
import { packCab, packShell, unpackMesh } from '../../src/vehicles/ultra/shellPack';
import { WORK_CABS, WORK_CAB_KEYS } from '../../src/vehicles/ultra/workCabs';

const mesh = (g: THREE.BufferGeometry) => new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));

describe.each(WORK_CAB_KEYS)('kabina %s', (key) => {
  const packed = packCab(key), solid = mesh(unpackMesh(packed.solid)), glass = mesh(unpackMesh(packed.glass)), { spec, rear } = WORK_CABS[key], eye = new THREE.Vector3(...spec.cockpit.camera);
  const hit = (m: THREE.Mesh, x: number, y: number, z: number, from = eye) => new THREE.Raycaster(from, new THREE.Vector3(x, y, z).normalize()).intersectObject(m)[0];

  it('má přístroje, displej a volant před řidičem', () => {
    const mats = new Set(Array.from(carInfo(packed.solid.aInfo, 0), (m) => m & 127));
    for (const m of [MAT.GAUGE, MAT.SCREEN, MAT.WHEEL_WRAP, MAT.SEAT]) expect(mats.has(m)).toBe(true);
    expect(packed.screen![2]).toBeGreaterThan(eye.z);
    expect(packed.screen![1]).toBeLessThan(eye.y);
  });

  it('řidič vidí dopředu i do stran sklem a strop, podlaha a zadní stěna jsou zavřené', () => {
    for (const [x, y, z] of [[0, 0, 1], [0.12, -0.1, 1], [-0.35, 0, 1], [1, -0.05, 0.25], [-1, -0.05, 0.25]] as const) {
      expect(hit(glass, x, y, z), `sklo ${x} ${y} ${z}`).toBeDefined();
      expect(hit(solid, x, y, z)?.distance ?? Infinity, `výhled ${x} ${y} ${z}`).toBeGreaterThan(hit(glass, x, y, z).distance - 0.03);
    }
    for (const [x, y, z] of [[0, 1, 0], [0, -1, 0.2], [0, 0.1, -1], [-0.4, -0.2, -1], [0.9, -0.8, 0.1]] as const) expect(hit(solid, x, y, z)?.distance, `${x} ${y} ${z}`).toBeLessThan(2.6);
  });

  it('kabina končí před nástavbou a neplave pod vozovkou', () => {
    const box = new THREE.Box3().setFromBufferAttribute(solid.geometry.getAttribute('position') as THREE.BufferAttribute);
    expect(box.min.z).toBeGreaterThanOrEqual(rear - 0.01);
    expect(box.min.y).toBeGreaterThan(0.05);
    expect(eye.z).toBeGreaterThan(box.min.z + 0.4);
  });
});

describe('odříznutý model', () => {
  it.each([['odtah', towChassis(true), 'cab-tow'], ['svoz', carBatchOpaqueGeometry('wasteTruck', 0), 'cab-waste']] as const)('%s: před řezem zůstanou jen kola, za ním nic nechybí', (_n, src, key) => {
    const cut = clipFront(src, WORK_CABS[key].rear), pos = cut.getAttribute('position'), wheel = cut.getAttribute('aWheel');
    let wheels = 0;
    for (let i = 0; i < pos.count; i++) if (wheel.getY(i) > 0) wheels++; else expect(pos.getZ(i)).toBeLessThanOrEqual(WORK_CABS[key].rear + 1e-5);
    expect(wheels).toBeGreaterThan(0);
    expect(Object.keys(cut.attributes)).toEqual(Object.keys(src.attributes));
    const behind = (g: THREE.BufferGeometry) => { let a = 0; const p = g.getAttribute('position'), t = new THREE.Triangle(), v = g.index!; for (let i = 0; i < v.count; i += 3) { t.setFromAttributeAndIndices(p, v.getX(i), v.getX(i + 1), v.getX(i + 2)); if (Math.max(t.a.z, t.b.z, t.c.z) < WORK_CABS[key].rear) a += t.getArea(); } return a; };
    expect(behind(cut)).toBeGreaterThanOrEqual(behind(src) - 1e-6);
  });
});

/** Zvenku se vozy údržby nesmí změnit: počet trojúhelníků a obal podle druhu a úrovně. */
it('vnější model vozů údržby se nemění', () => {
  const shape = Object.fromEntries(MAINTENANCE_KINDS.flatMap((kind) => ([0, 1] as const).map((lod) => {
    const g = maintenanceGeometry(kind, lod); g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    return [`${kind}|${lod}`, [g.index!.count / 3, ...min.toArray(), ...max.toArray()].map((n) => +n.toFixed(3)).join(' ')];
  })));
  expect(shape).toMatchInlineSnapshot(`
    {
      "plough|0": "520 -1.085 0 -2.84 1.085 2.07 2.48",
      "plough|1": "316 -0.96 0 -2.84 0.96 2.07 2.48",
      "salt|0": "508 -1.085 0 -2.84 1.085 2.07 2.41",
      "salt|1": "304 -0.96 0 -2.84 0.96 2.07 2.41",
      "sweep|0": "600 -1.24 0 -2.46 1.24 2.07 2.41",
      "sweep|1": "336 -1.25 0 -2.46 1.25 2.07 2.41",
      "water|0": "704 -1.085 0 -2.46 1.085 2.336 2.65",
      "water|1": "368 -1.035 0 -2.46 1.035 2.336 2.555",
    }
  `);
});

/** Levý přední sloupek ve výšce očí: meze jsou vlastní odhad podle běžných aut, ne údaj ze zdroje. */
for (const [body, most] of [['van', 12], ['ambulance', 12], ['mpv', 12], ['cab-tow', 14], ['cab-waste', 14], ['cab-service', 14]] as const) preparedTest(`sloupek vozu ${body} nezakryje křižovatku`, 2, function* () {
  const cab = body === 'cab-tow' || body === 'cab-waste' || body === 'cab-service';
  const packed = cab ? packCab(body) : packShell(body, 'near');
  yield;
  const g = unpackMesh(packed.solid), [x, y, z] = (cab ? WORK_CABS[body].spec : BODY_SPECS[body]).cockpit.camera;
  // stačí trojúhelníky protínající vodorovnou rovinu očí před řidičem
  const p = g.getAttribute('position'), all = g.index!.array, at: number[] = [];
  for (let i = 0; i < all.length; i += 3) { const v = [all[i], all[i + 1], all[i + 2]], ys = v.map((k) => p.getY(k)); if (Math.min(...ys) <= y && Math.max(...ys) >= y && v.some((k) => p.getZ(k) > z)) at.push(...v); }
  g.setIndex(at);
  const post = mesh(g), eye = new THREE.Vector3(x, y, z);
  yield;
  let run = 0, widest = 0;
  for (let a = 10; a < 65; a += 0.5) { const r = a * Math.PI / 180; run = new THREE.Raycaster(eye, new THREE.Vector3(Math.sin(r), 0, Math.cos(r)), 0, 3).intersectObject(post).length ? run + 0.5 : 0; widest = Math.max(widest, run); }
  expect(widest).toBeGreaterThan(2);
  expect(widest).toBeLessThanOrEqual(most);
});
