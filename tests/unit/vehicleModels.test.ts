// Modely MHD (src/transit/models.ts) a vozidel hráče (src/vehicles/models.ts): stropy trojúhelníků, rozměry,
// poloha cedule, stavebnice ColorGeo (src/vehicles/colorGeo.ts).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { CONTACT_HEIGHT } from '../../src/transit/tramWireHeight';
import { ColorGeo, triCount } from '../../src/vehicles/colorGeo';
import { ROWBOAT_FREEBOARD } from '../../src/vehicles/paddleCraftLogic';
import {
  MODEL_CAPS, TRAM_TYPES, SIGN_POS, BUS_COLORS, busColorFor, articulatedBus, articulatedRoadGeometry, tramGeometry, busGeometry, trolleybusGeometry,
  funicularChassisGeometry, funicularDoorGeometry, funicularGeometry, funicularWindowGeometry, ferryGeometry, historicTramGeometry, HISTORIC_TRAM, trainCarGeometry, type Lod,
} from '../../src/transit/models';
import { bikeModel, cargoBikeModel, scooterModel, boatModel, rowboatModel, planeModel, bakeProxy, proxyKey, type VehicleModel } from '../../src/vehicles/models';

const bbox = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };
const LODS: Lod[] = [0, 1];

describe('ColorGeo', () => {
  it('kvádr má 12 trojúhelníků, sloučená geometrie je indexovaná s barvou', () => {
    const g = new ColorGeo().box(1, 2, 3, 0, 1, 0, '#ff0000').box(1, 1, 1, 5, 0, 0, '#00ff00').build();
    expect(triCount(g)).toBe(24);
    expect(g.index).not.toBeNull();
    expect(g.attributes.color.count).toBe(g.attributes.position.count);
    const b = bbox(g);
    expect(b.min.x).toBeCloseTo(-0.5); expect(b.max.x).toBeCloseTo(5.5); expect(b.max.y).toBeCloseTo(2);
  });

  it('loft: stěny a víčka mají normály ven bez ohledu na směr obrysu', () => {
    const sq: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const outline of [sq, [...sq].reverse()]) {
      const g = new ColorGeo().prism(outline, 0, 2, '#fff').build();
      expect(triCount(g)).toBe(2 * 4 + 2 * 2);
      const p = g.attributes.position, n = g.attributes.normal, idx = g.index!;
      for (let t = 0; t < idx.count; t += 3) {
        const c = new THREE.Vector3();
        for (let k = 0; k < 3; k++) c.add(new THREE.Vector3().fromBufferAttribute(p, idx.getX(t + k)));
        c.divideScalar(3).sub(new THREE.Vector3(0, 1, 0)); // střed hranolu
        const nn = new THREE.Vector3().fromBufferAttribute(n, idx.getX(t));
        expect(nn.dot(c)).toBeGreaterThan(0);
      }
    }
  });
});

describe('modely MHD', () => {
  it('vzdálený vlak nekreslí sloupky oken a zachová obrys obou pater', () => {
    for (const kind of ['head', 'mid', 'tail'] as const) {
      const near = trainCarGeometry(kind, 0), far = trainCarGeometry(kind, 1);
      expect(triCount(near) - triCount(far)).toBe(72);
      expect(bbox(far).equals(bbox(near))).toBe(true);
    }
  });

  it('stropy trojúhelníků LOD0 / LOD1 na vůz', () => {
    const models: [keyof typeof MODEL_CAPS, (l: Lod) => THREE.BufferGeometry][] = [
      ['tram', (l) => tramGeometry('articulated', l)],
      ['tram', (l) => tramGeometry('short', l)],
      ['tram', (l) => historicTramGeometry('motor', l)],
      ['tram', (l) => historicTramGeometry('trailer', l)],
      ['bus', (l) => busGeometry(BUS_COLORS[0], l)],
      ['bus', (l) => busGeometry(BUS_COLORS[1], l)],
      ['bus', (l) => articulatedRoadGeometry(l)],
      ['trolleybus', (l) => trolleybusGeometry(l)],
      ['funicular', (l) => funicularGeometry(l)],
      ['ferry', (l) => ferryGeometry(l)],
    ];
    for (const [kind, make] of models) {
      const [t0, t1] = LODS.map((l) => triCount(make(l)));
      expect(t0, `${kind} LOD0`).toBeLessThanOrEqual(MODEL_CAPS[kind][0]);
      expect(t1, `${kind} LOD1`).toBeLessThanOrEqual(MODEL_CAPS[kind][1]);
      expect(t1, `${kind} LOD1 < LOD0`).toBeLessThan(t0 / 2);
    }
    expect(MODEL_CAPS.tram).toEqual([1200, 250]);
    expect(MODEL_CAPS.bus).toEqual([800, 200]);
  });

  it('lanovka dodrží strop LOD0 i s podvozkem, dveřmi, okny a čtyřmi svítilnami', () => {
    const body = [funicularGeometry(), funicularChassisGeometry(), funicularWindowGeometry(),
      funicularDoorGeometry(-1), funicularDoorGeometry(1)];
    const lamps = 4 * triCount(new THREE.BoxGeometry());
    expect(body.reduce((sum, geometry) => sum + triCount(geometry), lamps)).toBeLessThanOrEqual(MODEL_CAPS.funicular[0]);
  });

  it('délka vozů odpovídá typu, LOD0 a LOD1 mají stejný obrys', () => {
    for (const t of Object.values(TRAM_TYPES)) {
      expect(t.length).toBeCloseTo(t.cars * t.carLength + (t.cars - 1) * t.gap, 6);
      for (const l of LODS) {
        const b = bbox(tramGeometry(t.kind, l));
        const len = b.max.z - b.min.z;
        expect(b.max.y, `smýkadlo ${t.kind}, LOD${l}`).toBeCloseTo(CONTACT_HEIGHT, 3);
        expect(len, `${t.kind} LOD${l}`).toBeGreaterThan(t.carLength - 0.1);
        expect(len, `${t.kind} LOD${l}`).toBeLessThan(t.carLength + 0.8); // spřáhla a nárazníky
        expect(b.max.x - b.min.x).toBeLessThan(3.2); // šířka vozu 2,44–2,48 m + zrcátka
        expect(b.min.y).toBeGreaterThanOrEqual(-0.01);
      }
    }
    expect(TRAM_TYPES.articulated.length).toBe(31);
    expect(TRAM_TYPES.short.cars).toBe(2);
    const bus = bbox(busGeometry('#123456'));
    expect(bus.max.z - bus.min.z).toBeCloseTo(12, 0);
    const tb = bbox(trolleybusGeometry());
    expect(tb.max.z - tb.min.z).toBeCloseTo(17.8, 0);
    expect(tb.max.y).toBeCloseTo(5.6, 1); // sběrače dosáhnou na troleje
  });

  it('historická linka má samostatný motorový vůz a vlek bez značek, v rozpočtu LOD', () => {
    for (const part of ['motor', 'trailer'] as const) {
      const near = historicTramGeometry(part, 0), far = historicTramGeometry(part, 1);
      expect(triCount(near)).toBeLessThanOrEqual(MODEL_CAPS.tram[0]);
      expect(triCount(far)).toBeLessThanOrEqual(MODEL_CAPS.tram[1]);
      expect(triCount(far)).toBeLessThan(triCount(near) / 2);
      const b = bbox(near);
      expect(b.max.x - b.min.x).toBeLessThan(2.6);
      expect(b.max.z - b.min.z).toBeGreaterThan(part === 'motor' ? HISTORIC_TRAM.motorLength - 0.1 : HISTORIC_TRAM.trailerLength - 0.1);
      expect(b.max.z - b.min.z).toBeLessThan(part === 'motor' ? HISTORIC_TRAM.motorLength + 0.7 : HISTORIC_TRAM.trailerLength + 0.7);
      expect(b.min.y).toBeGreaterThanOrEqual(0);
    }
    expect(bbox(historicTramGeometry('motor')).max.y).toBeCloseTo(CONTACT_HEIGHT, 1);
  });

  it('cedule linky je na čele prvního vozu, před sklem a ne uvnitř skříně', () => {
    for (const t of Object.values(TRAM_TYPES)) {
      const b = bbox(tramGeometry(t.kind));
      const [y, z] = t.sign;
      expect(z).toBeGreaterThan(t.carLength / 2 - 0.5);
      expect(z).toBeLessThan(b.max.z + 0.05);
      expect(y).toBeGreaterThan(2); expect(y).toBeLessThan(b.max.y);
    }
    for (const [kind, geo] of [['bus', busGeometry('#000')], ['trolleybus', trolleybusGeometry()]] as const) {
      const b = bbox(geo);
      expect(SIGN_POS[kind][1]).toBeGreaterThan(b.max.z - 0.6);
      expect(SIGN_POS[kind][1]).toBeLessThanOrEqual(b.max.z + 0.05);
    }
  });

  it('městská kloubová 136 a příměstský standardní vůz mají odlišný profil', () => {
    expect(articulatedBus('136')).toBe(true);
    expect(articulatedBus('312')).toBe(false);
    expect(busColorFor('136')).not.toBe(busColorFor('312'));
    const b = bbox(articulatedRoadGeometry(0));
    expect(b.max.z - b.min.z).toBeCloseTo(17.8, 0);
    expect(b.max.y).toBeLessThan(3.6); // bez trolejových sběračů
  });
});

describe('vozidla hráče', () => {
  const models: [string, () => VehicleModel][] = [
    ['ebike', () => bikeModel('#2ecc71')], ['cargoBike', () => cargoBikeModel('#65745e')], ['escooter', () => scooterModel('#e67e22')],
    ['boat', () => boatModel('#1f4e79')], ['paddle', () => boatModel('#f1c40f', true)], ['rowboat', () => rowboatModel('#8b6848')], ['plane', () => planeModel()],
  ];
  const tris = (o: THREE.Object3D) => { let n = 0; o.traverse((m) => { if ((m as THREE.Mesh).isMesh) n += triCount((m as THREE.Mesh).geometry); }); return n; };
  const meshes = (o: THREE.Object3D) => { let n = 0; o.traverse((m) => { if ((m as THREE.Mesh).isMesh) n++; }); return n; };

  it('málo meshů (draw callů) a rozumný počet trojúhelníků', () => {
    for (const [k, make] of models) {
      const m = make();
      // nákladní kolo má navíc vidlici, která se otáčí odděleně od řídítek; zaparkované kreslí jediný zástupce
      expect(meshes(m.root), k).toBeLessThanOrEqual(k === 'cargoBike' ? 8 : 7);
      expect(tris(m.root), k).toBeLessThanOrEqual(k === 'plane' ? 1500 : 1000);
    }
  });

  it('pohyblivé díly: kola, vrtule a podvozek letadla', () => {
    const p = planeModel();
    expect(p.prop).toBeDefined();
    expect(p.wheels.length).toBe(3);
    expect(p.gear!.length).toBeGreaterThanOrEqual(3);
    for (const w of p.wheels) expect(p.gear).toContain(w);
    expect(bikeModel('#fff').wheels.length).toBe(2);
    expect(cargoBikeModel('#fff').wheels.length).toBe(2);
    expect(scooterModel('#fff').wheels.length).toBe(2);
    expect(bikeModel('#fff').wheelRadius).toBeCloseTo(0.375, 2);
    expect(scooterModel('#fff').wheelRadius).toBeCloseTo(0.11, 2);
  });

  it('veslice má kýl pod vodoryskou, vysoké boky, zvednuté konce, dvě lavice a opěrku', () => {
    const model = rowboatModel('#8b6848');
    const hull = model.root.children.find((part) => part.name === 'rowboat-hull') as THREE.Mesh;
    const bounds = bbox(hull.geometry);
    expect(bounds.min.y + ROWBOAT_FREEBOARD).toBeLessThan(0);
    expect(bounds.max.y + ROWBOAT_FREEBOARD).toBeGreaterThan(0.4);
    const p = hull.geometry.attributes.position;
    const endY = (limit: number, at: (z: number, limit: number) => boolean) => {
      let y = -Infinity;
      for (let i = 0; i < p.count; i++) if (at(p.getZ(i), limit)) y = Math.max(y, p.getY(i));
      return y;
    };
    expect(endY(1.7, (z, limit) => z >= limit) + ROWBOAT_FREEBOARD).toBeGreaterThan(0.7);
    expect(endY(-1.6, (z, limit) => z <= limit) + ROWBOAT_FREEBOARD).toBeGreaterThan(0.7);
    expect(model.root.children.filter((part) => part.name.startsWith('rowboat-bench')).length).toBe(2);
    expect(model.root.children.some((part) => part.name === 'rowboat-foot-brace')).toBe(true);
    expect(model.oars).toHaveLength(2);
  });

  it('rozměry a kotvy jezdce zůstávají (sedlo kola, řídítka koloběžky, rozpětí letadla)', () => {
    const size = (m: VehicleModel) => new THREE.Box3().setFromObject(m.root);
    const plane = size(planeModel());
    expect(plane.max.x - plane.min.x).toBeCloseTo(10, 0);
    expect(plane.max.z - plane.min.z).toBeLessThan(9);
    const bike = size(bikeModel('#fff'));
    expect(bike.max.y).toBeGreaterThan(1.0); expect(bike.max.y).toBeLessThan(1.3);
    expect(bike.max.z - bike.min.z).toBeLessThan(2.0);
    const cargo = size(cargoBikeModel('#fff'));
    expect(cargo.max.y).toBeGreaterThan(1.0);
    expect(cargo.max.z - cargo.min.z).toBeGreaterThan(2.5);
    expect(cargo.max.z - cargo.min.z).toBeLessThan(3.2);
    const sc = size(scooterModel('#fff'));
    expect(sc.max.y).toBeGreaterThan(1.05); expect(sc.max.y).toBeLessThan(1.25);
    const boat = size(boatModel('#fff'));
    expect(boat.max.z - boat.min.z).toBeCloseTo(9.1, 0);
  });

  it('zástupce zaparkovaného vozidla převezme barvy vrcholů (lak podle barvy)', () => {
    const a = bakeProxy(boatModel('#ff0000'), proxyKey('boat', '', '#ff0000-test'));
    const b = bakeProxy(boatModel('#0000ff'), proxyKey('boat', '', '#0000ff-test'));
    const col = (m: THREE.Mesh) => { const c = m.geometry.attributes.color; let r = 0, bl = 0; for (let i = 0; i < c.count; i++) { r += c.getX(i); bl += c.getZ(i); } return { r, bl }; };
    expect(col(a).r).toBeGreaterThan(col(b).r);
    expect(col(b).bl).toBeGreaterThan(col(a).bl);
  });
});
