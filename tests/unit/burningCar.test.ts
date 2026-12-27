// Hořící auto u zásahu hasičů: v Ultra ho kreslí společná dávka podrobných aut, jinde beze změny malá dávka zásahu.
import { Color, Group, Matrix4, PerspectiveCamera, ShaderLib, Vector3, type WebGLRenderer } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ultra = vi.hoisted(() => ({ cars: null as unknown }));
vi.mock('../../src/vehicles/carUltra', async (load) => ({ ...(await load<object>()), ultraCars: () => ultra.cars }));

import { FireCall } from '../../src/missions/FireCall';
import { wheelSpots } from '../../src/vehicles/carGeometry';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { BURNT_PAINT } from '../../src/vehicles/carUltra';
import { carBodyMaterial } from '../../src/vehicles/ultra/carMaterials';
import { packFleet, packShell } from '../../src/vehicles/ultra/shellPack';
import { UltraCars } from '../../src/vehicles/ultra/UltraCars';

const g = new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 40 }) : () => {}), set: () => true });
const canvas = { createElement: () => ({ getContext: () => g }) };

// Podrobná karoserie se na pomalém runneru staví skoro pět sekund a rozdělit nejde. Testy ji jen
// čtou, proto se všechny tři úrovně postaví jednou při načtení souboru.
vi.stubGlobal('document', canvas);
const shells = (['near', 'mid', 'far'] as const).map((level) => packShell('sedan', level));
vi.unstubAllGlobals();

describe('hořící auto', () => {
  let cars: UltraCars, drawn: string[], call: { carRoot: Group; carCondition: string; bin: unknown; ctx: { camera: PerspectiveCamera }; writeCar(): void };
  const visible = () => { const [solid, glass] = cars.group.children as unknown as { getVisibleAt(i: number): boolean; getMatrixAt(i: number, m: Matrix4): Matrix4 }[];
    return Array.from({ length: 8 }, (_, i) => i).filter((i) => solid.getVisibleAt(i)).map((i) => ({ glass: glass.getVisibleAt(i), at: new Vector3().setFromMatrixPosition(solid.getMatrixAt(i, new Matrix4())) })); };

  beforeEach(() => {
    vi.stubGlobal('document', canvas);
    try { cars = new UltraCars(packFleet(shells)); } finally { vi.unstubAllGlobals(); }
    ultra.cars = cars; drawn = [];
    const carRoot = new Group(); new Group().add(carRoot); carRoot.position.set(5, 1, -7); carRoot.rotation.y = 0.6;
    call = Object.assign(Object.create(FireCall.prototype), {
      carRoot, carCondition: 'intact', bin: null, ctx: { camera: new PerspectiveCamera() }, carMatrix: new Matrix4(), carPaint: new Color('#457688'), white: new Color(1, 1, 1), shells: null, shell: null,
      carBatch: { begin: () => { drawn = []; }, end: () => {}, add: (b: string) => drawn.push(b), addCustom: (b: string) => drawn.push(b) },
    });
  });

  it('v Ultra stojí jedno podrobné auto na místě zásahu a po uhašení je bez skel', () => {
    call.writeCar(); call.writeCar();
    expect(drawn).toEqual([]); expect(visible()).toHaveLength(1);
    expect(visible()[0].glass).toBe(true); expect(visible()[0].at.toArray()).toEqual([5, 1, -7]);
    call.carCondition = 'burnt'; call.writeCar();
    expect(visible()).toHaveLength(1); expect(visible()[0].glass).toBe(false);
  });

  it('zmizí po odklizení, u popelnice i po odchodu z Ultra a po návratu nezůstane stát dvakrát', () => {
    const root = call.carRoot, street = root.parent!;
    call.writeCar(); root.removeFromParent(); call.writeCar(); expect(visible()).toHaveLength(0);
    street.add(root); call.bin = {}; call.writeCar(); expect(visible()).toHaveLength(0);
    call.bin = null; call.writeCar(); expect(visible()).toHaveLength(1);
    ultra.cars = null; call.writeCar();
    expect(visible()).toHaveLength(0); expect(drawn).toEqual(['sedan']);
    ultra.cars = cars; call.writeCar(); expect(visible()).toHaveLength(1); expect(drawn).toEqual([]);
  });

  it('daleko od kamery a mimo Ultra kreslí auto běžná dávka', () => {
    call.ctx.camera.position.set(200, 0, 0); call.writeCar();
    expect(visible()).toHaveLength(0); expect(drawn).toEqual(['sedan']);
    ultra.cars = null; call.carCondition = 'burnt'; call.writeCar(); expect(drawn).toEqual(['sedan|burnt|1']);
  });

  it('stojí všemi koly na nakreslené dlažbě a naklání se se svahem', () => {
    const inner = call as unknown as { drawn: (x: number, z: number) => number; seatCar(): void }, root = call.carRoot;
    root.rotation.order = 'YXZ';
    for (const slope of [(x: number, z: number) => 3 + 0.07 * x - 0.04 * z, (x: number) => 1.2 - 0.09 * x, () => 0.35]) {
      inner.drawn = slope; inner.seatCar(); root.updateMatrixWorld(true);
      for (const [x, z] of wheelSpots(BODY_SPECS.sedan)) { const p = new Vector3(x, 0, z).applyMatrix4(root.matrixWorld); expect(Math.abs(p.y - slope(p.x, p.z))).toBeLessThan(0.01); }
      expect(root.rotation.y).toBeCloseTo(0.6, 6);
    }
  });

  it('shader pozná ohořelý vůz podle záporné barvy, kterou žádný lak nemá', () => {
    expect(BURNT_PAINT.r).toBeLessThan(0);
    vi.stubGlobal('document', canvas);
    try {
      const m = carBodyMaterial(null, true), sh = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader } as unknown as Parameters<typeof m.onBeforeCompile>[0];
      m.onBeforeCompile(sh, null as unknown as WebGLRenderer);
      const burnt = sh.fragmentShader.indexOf('if (vPaint.r < 0.0)');
      expect(burnt).toBeGreaterThan(sh.fragmentShader.indexOf('carA.rgb = vPaint')); expect(burnt).toBeLessThan(sh.fragmentShader.indexOf('diffuseColor.rgb = carA.rgb'));
    } finally { vi.unstubAllGlobals(); }
  });
});
