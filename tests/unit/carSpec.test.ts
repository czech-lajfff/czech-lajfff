// Tabulka CarSpec (src/vehicles/carSpecs.ts), plný model auta a zástupci (src/vehicles/models.ts).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { BODY_SPECS, CAR_SPECS, CAR_BODIES, EMERGENCY_SPECS, EMERGENCY_KINDS, PASSENGER_BODIES, passengerBody, carModel, bakeProxy, proxyKey } from '../../src/vehicles/models';
import { wheelSpots } from '../../src/vehicles/carGeometry';

const box = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);
const SPECS = Object.values(BODY_SPECS);

describe('CarSpec', () => {
  it('klíč tabulky odpovídá karoserii, druhy a IZS mají výchozí karoserie', () => {
    for (const [k, s] of Object.entries(BODY_SPECS)) expect(s.body).toBe(k);
    expect(CAR_BODIES).toHaveLength(14);
    for (const [k, s] of Object.entries(CAR_SPECS)) expect(s.kind).toBe(k);
    for (const k of EMERGENCY_KINDS) expect(EMERGENCY_SPECS[k].body).toBe(k);
    expect(CAR_SPECS.van).toMatchObject({ body: 'van', length: 5.0, wheelbase: 3.1, seatY: 0.78, radius: 1.1 });
    expect(CAR_SPECS.taxi.paintMask).toBe(false);
  });

  it('rozměry odpovídají třídě vozu (hatchback < sedan ≈ kombi, SUV vyšší, IZS větší)', () => {
    const B = BODY_SPECS;
    expect(B.hatchback.length).toBeLessThan(B.sedan.length);
    expect(B.estate.length).toBeCloseTo(B.sedan.length);
    expect(B.suv.height).toBeGreaterThan(B.estate.height + 0.15);
    expect(B.suv.wheelRadius).toBeGreaterThan(B.sedan.wheelRadius);
    expect(B.mpv.height).toBeGreaterThan(B.suv.height);
    expect(B.liftback.shape.rearTop - B.liftback.shape.rearBase).toBeGreaterThan(B.sedan.shape.rearTop - B.sedan.shape.rearBase);
    expect(B.van.height).toBeGreaterThan(2);
    expect(B.ambulance.length).toBeGreaterThan(B.van.length);
    expect(B.fire.length).toBeGreaterThan(B.ambulance.length);
    for (const s of SPECS) {
      expect(s.length).toBeGreaterThanOrEqual(3.9);
      expect(s.length, s.body).toBeLessThanOrEqual(s.body === 'wasteTruck' ? 8.3 : 7);
      expect(s.width).toBeGreaterThanOrEqual(1.7);
      expect(s.width, s.body).toBeLessThanOrEqual(s.body === 'wasteTruck' ? 2.6 : 2.2);
    }
  });

  it('rozměry jsou fyzikálně rozumné a kapsle nepřesahuje karoserii', () => {
    for (const s of SPECS) {
      // kapsle smí přesáhnout karoserii nejvýš o pár centimetrů (nárazník, zaoblení)
      expect(s.capsuleHalf + s.capsuleRadius).toBeLessThanOrEqual(s.length / 2 + 0.1);
      expect(s.capsuleHalf + s.capsuleRadius).toBeGreaterThan(s.length / 2 - 0.05);
      expect(s.capsuleRadius).toBeCloseTo(s.width / 2 + 0.05, 6);
      expect(s.wheelbase).toBeLessThan(s.length);
      expect(2 * s.axleZ).toBeCloseTo(s.wheelbase);
      expect(s.axleZ + s.wheelRadius).toBeLessThan(s.length / 2);
      if (s.extraAxleZ !== undefined) expect(Math.abs(s.extraAxleZ) + s.wheelRadius).toBeLessThan(s.length / 2);
      expect(s.track + s.wheelWidth / 2).toBeLessThanOrEqual(s.width / 2 + 0.02);
      expect(s.seatY).toBeGreaterThan(0);
      expect(s.radius).toBeGreaterThanOrEqual(s.width / 2);
    }
  });

  it('kabina drží kameru za čelním sklem a volant i palubní desku před řidičem', () => {
    for (const s of SPECS) {
      expect(s.cockpit.camera[0]).toBeGreaterThan(0);
      expect(s.cockpit.camera[1]).toBeGreaterThan(s.seatY);
      expect(s.cockpit.camera[2]).toBeLessThan(s.cockpit.windshield.lower[0]);
      expect(s.cockpit.camera[2]).toBeLessThan(s.cockpit.windshield.upper[0] - 0.15);
      expect(s.cockpit.wheel[2]).toBeGreaterThan(s.cockpit.camera[2]);
      expect(s.cockpit.dashboard[2]).toBeGreaterThan(s.cockpit.wheel[2]);
      expect(s.cockpit.dashboard[1]).toBeLessThan(s.cockpit.camera[1]);
      expect(s.cockpit.dashboard[2]).toBeLessThan(s.cockpit.windshield.lower[0]);
      expect(s.cockpit.windshield.lowerHalf).toBeGreaterThan(s.cockpit.camera[0]);
    }
  });

  it('kotvy světel leží na čele a zádi karoserie, symetricky, majáky jen IZS na střeše', () => {
    for (const s of SPECS) {
      expect(s.lights.head).toHaveLength(2);
      expect(s.lights.tail).toHaveLength(2);
      for (const [x, y, z] of s.lights.head) { expect(z).toBeCloseTo(s.length / 2, 1); expect(Math.abs(x)).toBeLessThan(s.width / 2); expect(y).toBeGreaterThan(s.shape.sill); }
      for (const [x, y, z] of s.lights.tail) { expect(z).toBeCloseTo(-s.length / 2, 1); expect(Math.abs(x)).toBeLessThan(s.width / 2); expect(y).toBeGreaterThan(s.shape.sill); }
      expect(s.lights.head[0][0]).toBeCloseTo(-s.lights.head[1][0]);
      if (s.beacon) { expect(s.beacon.y).toBeGreaterThanOrEqual(s.height - 0.3); expect(Math.abs(s.beacon.z)).toBeLessThan(s.length / 2); }
      expect(!!s.beacon).toBe(s.body === 'ambulance' || s.body === 'fire' || s.body === 'police' || s.body === 'responseVan');
    }
  });

  it('výběr osobní karoserie: podíly dávají 1 a pokrývají celý interval', () => {
    expect(PASSENGER_BODIES.reduce((a, [, p]) => a + p, 0)).toBeCloseTo(1);
    const seen = new Set<string>();
    for (let r = 0; r < 1; r += 0.01) seen.add(passengerBody(r));
    expect([...seen].sort()).toEqual(['coupe', 'estate', 'hatchback', 'liftback', 'mpv', 'sedan', 'suv']);
    expect(passengerBody(0.9999)).toBe('sedan');
  });

  it('plný model odpovídá tabulce: délka, šířka, výška, kola a světla', () => {
    for (const s of SPECS) {
      const m = carModel('#336699', s);
      const b = box(m.root.children[0]); // karoserie (první díl)
      expect(b.max.z - b.min.z).toBeCloseTo(s.length, 1);
      // šířka se zrcátky
      expect(b.max.x - b.min.x).toBeGreaterThanOrEqual(s.width);
      expect(b.max.x - b.min.x).toBeLessThan(s.width + 0.45);
      expect(b.max.y).toBeGreaterThanOrEqual(s.height - 1e-3);
      expect(b.max.y).toBeLessThan(s.height + 0.3);
      const spots = wheelSpots(s);
      expect(m.wheels).toHaveLength(spots.length);
      const glass = m.root.getObjectByName('car-glass') as THREE.Mesh;
      expect(glass).toBeDefined();
      expect(glass.material).toMatchObject({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
      expect(m.wheelRadius).toBe(s.wheelRadius);
      for (let i = 0; i < m.wheels.length; i++) {
        const w = m.wheels[i], [x, z] = spots[i];
        expect(w.position.x).toBeCloseTo(x);
        expect(w.position.y).toBe(s.wheelRadius);
        expect(w.position.z).toBeCloseTo(z);
        expect(w.rotation.order).toBe('YXZ');
      }
      // přední kola jsou první dvě (natočení v Vehicles.drive)
      expect(m.wheels[0].position.z).toBeGreaterThan(0); expect(m.wheels[1].position.z).toBeGreaterThan(0);
      const lb = box(m.lights![0]);
      expect(lb.max.z).toBeGreaterThan(s.length / 2);
      expect(lb.min.z).toBeLessThan(-s.length / 2);
      expect(lb.min.y).toBeCloseTo(Math.min(s.lights.head[0][1], s.lights.tail[0][1]) - 0.07, 3);
    }
  });

  it('kolo: otáčení kolem osy x po natočení kolem y (pořadí YXZ) nemění rovinu natočení', () => {
    const m = carModel('#336699', BODY_SPECS.sedan);
    const w = m.wheels[0];
    w.rotation.y = 0.4;
    for (const spin of [0, 1, 2.5]) {
      w.rotation.x = spin;
      w.updateMatrix();
      // osa kola (x) po natočení leží ve vodorovné rovině a míří o 0,4 rad stranou
      const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(w.quaternion);
      expect(axis.y).toBeCloseTo(0, 6);
      expect(Math.atan2(-axis.z, axis.x)).toBeCloseTo(0.4, 6);
    }
  });

  it('zástupce zachová barvy vrcholů karoserie (lak, sklo, pneumatiky)', () => {
    const geo = bakeProxy(carModel('#ff00ff', BODY_SPECS.sedan), proxyKey('test-bright', 'sedan', '#ff00ff')).geometry;
    const col = geo.attributes.color;
    let magenta = 0, glass = 0, tyre = 0;
    const g = new THREE.Color('#1c2733'), t = new THREE.Color('#151515');
    for (let i = 0; i < col.count; i++) {
      const r = col.getX(i), gg = col.getY(i), b = col.getZ(i);
      if (r === 1 && gg === 0 && b === 1) magenta++;
      if (Math.abs(r + g.r) < 1e-4 && Math.abs(gg - g.g) < 1e-4 && Math.abs(b - g.b) < 1e-4) glass++;
      if (Math.abs(r - t.r) < 1e-4 && Math.abs(gg - t.g) < 1e-4) tyre++;
    }
    expect(magenta).toBeGreaterThan(0);
    expect(glass).toBeGreaterThan(0);
    expect(tyre).toBeGreaterThan(0);
  });

  it('klíč cache zástupců rozlišuje druh, karoserii i barvu', () => {
    const keys = new Set([proxyKey('car', 'sedan', '#fff'), proxyKey('car', 'suv', '#fff'), proxyKey('car', 'sedan', '#000'), proxyKey('van', 'sedan', '#fff')]);
    expect(keys.size).toBe(4);
    const a = bakeProxy(carModel('#123456', BODY_SPECS.sedan), proxyKey('car', 'sedan', '#123456'));
    const b = bakeProxy(carModel('#123456', BODY_SPECS.sedan), proxyKey('car', 'sedan', '#123456'));
    const c = bakeProxy(carModel('#123456', BODY_SPECS.estate), proxyKey('car', 'estate', '#123456'));
    expect(a.geometry).toBe(b.geometry);
    expect(c.geometry).not.toBe(a.geometry);
  });
});
