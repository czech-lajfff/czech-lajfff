// Tvar a zastínění běžných aut na střední a vysoké (src/vehicles/carShape.ts, #1778).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BODY_SPECS, CAR_BODIES, PAINT_KEY, PASSENGER_BODIES } from '../../src/vehicles/carSpecs';
import { carBodyGeometry, splitCarGlass } from '../../src/vehicles/carGeometry';
import { CAR_SHAPE_ROOM, carBatchGeometry, CarBatch, prepareCarShape } from '../../src/vehicles/carBatch';
import { CAR_GLASS, carShaped, setCarShaped } from '../../src/vehicles/carShape';
import { triCount } from '../../src/vehicles/colorGeo';
import { installMultiDrawFallback } from '../../src/core/multiDrawFallback';

const PLAIN = [...PASSENGER_BODIES.map(([body]) => body), 'taxi', 'van'] as const;
/** zapne nebo vypne upravený tvar se všemi geometriemi naráz */
const shape = (on: boolean): void => { setCarShaped(on); prepareCarShape(Infinity); };

describe('tvar aut na střední a vysoké', () => {
  // první test souboru: geometrie upraveného tvaru ještě nejsou spočítané
  it('za běhu se počítá po krocích a tvar se zapne až po poslední', () => {
    const batch = new CarBatch('lazy', 1), id = batch.geometryId('sedan', 0), plain = batch.mesh.getGeometryRangeAt(id)!.count;
    setCarShaped(true);
    let steps = 0;
    for (; !carShaped() && steps < 1000; steps++) { batch.begin(); expect(batch.mesh.getGeometryRangeAt(id)!.count).toBe(plain); prepareCarShape(); }
    expect(steps).toBeGreaterThan(PLAIN.length * 3);
    batch.begin();
    expect(batch.mesh.getGeometryRangeAt(id)!.count).toBeGreaterThan(plain);
    shape(false);
  });

  it('rezerva v dávce stačí na upravený tvar', () => {
    for (const body of PLAIN) for (const lod of [0, 1] as const) {
      const a = carBatchGeometry(body, lod), b = carBatchGeometry(body, lod, true), room = lod ? 0 : CAR_SHAPE_ROOM;
      expect(b.attributes.position.count - a.attributes.position.count, body).toBeLessThanOrEqual(room);
      expect(b.index!.count - a.index!.count, body).toBeLessThanOrEqual(room);
    }
  });

  it('v LOD0 nejvýš 24 trojúhelníků navíc a pod stropem 600, LOD1 stejně; bez shaped beze změny', () => {
    for (const body of PLAIN) for (const lod of [0, 1] as const) {
      const a = triCount(carBodyGeometry(BODY_SPECS[body], lod, PAINT_KEY)), b = triCount(carBodyGeometry(BODY_SPECS[body], lod, PAINT_KEY, true, 'intact', lod, false, true));
      if (lod) expect(b, body).toBe(a);
      else { expect(b - a, body).toBeGreaterThan(0); expect(b - a, body).toBeLessThanOrEqual(24); expect(b, body).toBeLessThanOrEqual(600); }
    }
  });

  it('zastínění jen ztmavuje karoserii, normály zůstávají jednotkové a kola, skla i světla se nemění', () => {
    for (const body of PLAIN) {
      const plain = carBatchGeometry(body, 1), soft = carBatchGeometry(body, 1, true);
      const col = plain.getAttribute('color'), dark = soft.getAttribute('color'), wheel = plain.getAttribute('aWheel'), lamp = plain.getAttribute('aLamp'), n = soft.getAttribute('normal');
      expect(dark.count, body).toBe(col.count);
      let darker = 0;
      for (let i = 0; i < col.count; i++) {
        expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 4);
        if (col.getX(i) < 0 || wheel.getY(i) > 0 || lamp.getX(i) > 0) expect([dark.getX(i), dark.getY(i), dark.getZ(i)]).toEqual([col.getX(i), col.getY(i), col.getZ(i)]);
        else { expect(dark.getX(i)).toBeLessThanOrEqual(col.getX(i) + 1e-6); if (dark.getX(i) < col.getX(i) - 0.05) darker++; }
      }
      expect(darker, body).toBeGreaterThan(8);
    }
  });

  it('sklo upraveného tvaru zvenku ztmavne, zevnitř zůstane průhledné a SUV práh nepřesáhne kola', () => {
    const batch = new CarBatch('g', 1), [inside, outside] = batch.glassMesh.material as unknown as THREE.Material[];
    shape(true); batch.begin();
    expect([inside.opacity, outside.opacity]).toEqual([CAR_GLASS.plain, CAR_GLASS.outside]);
    shape(false); batch.begin();
    expect([inside.opacity, outside.opacity]).toEqual([CAR_GLASS.plain, CAR_GLASS.plain]);
    const spec = BODY_SPECS.suv, sillEnd = (shaped: boolean) => {
      const g = carBodyGeometry(spec, 0, PAINT_KEY, true, 'intact', 0, false, shaped), p = g.getAttribute('position');
      let max = 0;
      for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i) - spec.shape.sill) < 1e-4 && Math.abs(Math.abs(p.getX(i)) - spec.width / 2) < 0.02) max = Math.max(max, p.getZ(i));
      return max;
    };
    // ve výšce prahu pak nic nepřesahuje podběh předního kola
    const arch = spec.axleZ + spec.wheelRadius + 0.08;
    expect(sillEnd(true)).toBeLessThan(arch);
    expect(sillEnd(false)).toBeGreaterThan(arch);
  });

  it('dávka za běhu vymění tvar tam i zpět a lišty nepřijdou o sklo', () => {
    const batch = new CarBatch('t', 2), id = batch.geometryId('hatchback', 0);
    const count = () => batch.mesh.getGeometryRangeAt(id)!.count;
    batch.begin(); const plain = count();
    shape(true); batch.begin(); expect(count()).toBeGreaterThan(plain);
    batch.add('hatchback', 0, new THREE.Matrix4(), new THREE.Color()); batch.end();
    shape(false); batch.begin(); expect(count()).toBe(plain);
    for (const body of CAR_BODIES) {
      const glass = (shaped: boolean) => triCount(splitCarGlass(carBodyGeometry(BODY_SPECS[body], 0, PAINT_KEY, true, 'intact', 0, false, shaped)).glass);
      expect(glass(true), body).toBe(glass(false));
    }
  });

  // poslední test souboru: náhrada upraví BatchedMesh a shadery pro celý běh
  it('bez WEBGL_multi_draw vymění tvar a označí vrcholy číslem jejich geometrie', () => {
    const gl = new Proxy({}, { get: () => () => null }) as unknown as WebGL2RenderingContext;
    installMultiDrawFallback({ getContext: () => gl, renderBufferDirect: () => {}, domElement: { addEventListener: () => {} } } as unknown as THREE.WebGLRenderer);
    const batch = new CarBatch('f', 2), tags = batch.mesh.geometry.getAttribute('aFallbackGeometry');
    batch.begin();
    shape(true); batch.begin();
    for (const body of ['hatchback', 'suv', 'van'] as const) for (const lod of [0, 1] as const) {
      const id = batch.geometryId(body, lod), r = batch.mesh.getGeometryRangeAt(id)!;
      const used = new Set<number>(), index = batch.mesh.geometry.getIndex()!;
      for (let i = r.start; i < r.start + r.count; i++) used.add(tags.getX(index.getX(i)));
      expect([...used], `${body}|${lod}`).toEqual([id]);
    }
    shape(false); batch.begin();
  });

  it('po přepnutí tam i zpět má každý vůz svou instanci, geometrii a barvu', () => {
    const batch = new CarBatch('f2', 4), cars = [['hatchback', 0, '#1e3f8b'], ['suv', 1, '#b81f24'], ['sedan', 0, '#d9d9d6'], ['van', 0, '#e8e8e8']] as const;
    for (const shaped of [true, false, true]) {
      shape(shaped); batch.begin();
      for (const [body, lod, paint] of cars) batch.add(body, lod, new THREE.Matrix4(), new THREE.Color(paint));
      batch.end();
      cars.forEach(([body, lod, paint], i) => {
        expect(batch.mesh.getGeometryIdAt(i)).toBe(batch.geometryId(body, lod));
        expect(batch.mesh.getColorAt(i, new THREE.Color()).getHexString()).toBe(new THREE.Color(paint).getHexString());
      });
    }
    shape(false);
  });
});
