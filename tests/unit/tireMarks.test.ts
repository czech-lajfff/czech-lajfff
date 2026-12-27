// Stopy pneumatik: kdy vznikají, jak se napojují a že zásobník má pevnou velikost.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TIRE_SEGMENTS, TireMarks, liftMarks } from '../../src/vehicles/tireMarks';
import { arcadeMark, markSurface, wheelMark } from '../../src/vehicles/tireMarksLogic';
import { VehicleManager } from '../../src/vehicles/Vehicles';
import { drawnSurface } from '../../src/roads/drawnSurface';

describe('kdy vznikne stopa', () => {
  it('dnešní jízda: ruční brzda zadními koly, prudké brzdění z rychlosti slabě všemi', () => {
    expect([arcadeMark(10, 0, true, false), arcadeMark(10, 0, true, true)]).toEqual([1, 0]);
    expect(arcadeMark(20, -1, false, true)).toBeGreaterThan(0.3);
    expect(arcadeMark(-20, 1, false, false)).toBeGreaterThan(0.3);
    expect([arcadeMark(2, 0, true, false), arcadeMark(8, -1, false, true), arcadeMark(20, 1, false, true), arcadeMark(20, 0, false, true)]).toEqual([0, 0, 0, 0]);
  });
  it('vlastní fyzika: jen kolo na zemi, které prokluzuje nebo se smýká', () => {
    expect(wheelMark(true, 0.1, 0.1, 20)).toBe(0);
    expect(wheelMark(true, -1, 0, 20)).toBe(1);
    expect(wheelMark(true, 0, 0.5, 20)).toBe(1);
    expect([wheelMark(false, 1, 1, 20), wheelMark(true, 1, 1, 0.5)]).toEqual([0, 0]);
  });
  it('povrch: na mokru, sněhu a nezpevněné cestě nic, na kostkách slabší', () => {
    expect(markSurface('asphalt', 0, 0)).toBe(1);
    expect(markSurface('sett', 0, 0)).toBeLessThan(1);
    expect([markSurface('asphalt', 0.6, 0), markSurface('asphalt', 0, 0.5), markSurface('unpaved', 0, 0)]).toEqual([0, 0, 0]);
  });
});

describe('zásobník stop', () => {
  const drive = (m: TireMarks, wheel: number, from: number, to: number, strength = 1) => {
    for (let x = from; x <= to + 1e-6; x += 0.5) m.add(wheel, x, 1, 0, 0.2, strength);
  };
  it('jedna geometrie, do první stopy neviditelná; přerušení a přemístění se nenapojí', () => {
    const scene = new THREE.Scene(), m = new TireMarks(scene);
    expect([scene.children.length, m.mesh.visible]).toEqual([1, false]);
    drive(m, 0, 0, 2);
    expect([m.count, m.mesh.visible, m.mesh.geometry.drawRange.count]).toEqual([4, true, 24]);
    const p = m.mesh.geometry.getAttribute('position');
    // pás 0,2 m napříč směru jízdy
    expect(Math.abs(p.getZ(0) - p.getZ(1))).toBeCloseTo(0.2, 5);
    m.add(0, 2.5, 1, 0, 0.2, 0);
    m.add(0, 3, 1, 0, 0.2, 1);
    expect(m.count).toBe(4);
    m.add(0, 30, 1, 0, 0.2, 1);
    expect(m.count).toBe(4);
    m.add(0, 30.1, 1, 0, 0.2, 1);
    expect(m.count).toBe(4);
  });
  it('po zaplnění přepisuje nejstarší a po smazání začíná znovu', () => {
    const m = new TireMarks(new THREE.Scene()), bytes = () => Object.values(m.mesh.geometry.attributes).reduce((n, a) => n + a.array.byteLength, 0), before = bytes();
    drive(m, 0, 0, TIRE_SEGMENTS * 0.5 + 100);
    expect(m.count).toBe(TIRE_SEGMENTS);
    expect(bytes()).toBe(before);
    expect(before).toBeLessThan(130_000);
    m.clear();
    expect([m.count, m.mesh.visible]).toEqual([0, false]);
    drive(m, 0, 0, 0.5);
    expect(m.count).toBe(1);
  });
});

describe('řízené auto', () => {
  const car = { track: 0.8, axleZ: 1.3, wheelWidth: 0.2 };
  const setup = (marks?: TireMarks) => {
    let loads = 0;
    const self = { tireMarks: marks, roadWet: 0, snowCover: 0, roadSurfaceAt: () => 'asphalt', ctx: { collision: { groundAt: () => ({ y: 3 }) } }, loadTireMarks: () => { loads++; } };
    const skid = (VehicleManager.prototype as unknown as { skid(this: unknown, v: unknown, pedal: number, handbrake: boolean, own: null): void }).skid;
    const run = (z: number, handbrake: boolean, speed = 20) => skid.call(self, { carSpec: car, heading: 0, speed, pos: { x: 5, y: 3, z } }, 0, handbrake, null);
    return { run, loads: () => loads };
  };
  it('bez smyku se modul nestahuje, se smykem ano', () => {
    const s = setup();
    for (let z = 0; z < 5; z++) s.run(z, false);
    expect(s.loads()).toBe(0);
    s.run(5, true);
    expect(s.loads()).toBe(1);
  });
  it('ruční brzda kreslí dva pásy za zadními koly v rozchodu vozu', () => {
    const marks = new TireMarks(new THREE.Scene()), s = setup(marks);
    for (let z = 0; z <= 2; z++) s.run(z, true);
    expect(marks.count).toBe(4);
    const p = marks.mesh.geometry.getAttribute('position'), xs = new Set<number>();
    for (let i = 0; i < marks.count * 4; i++) { xs.add(Math.round(p.getX(i) * 10) / 10); expect(p.getZ(i)).toBeLessThan(2 - car.axleZ + 0.01); expect(p.getY(i)).toBeCloseTo(3.012, 3); }
    expect([...xs].sort()).toEqual([4.1, 4.3, 5.7, 5.9]);
  });
  it('leží na nakreslené vozovce, i když je výš než mostovka z kolizí', () => {
    drawnSurface.set('most', [{ position: [0, 3.056, -5, 10, 3.056, -5, 0, 3.056, 5, 10, 3.056, 5], road: new Array(16).fill(0), index: [0, 2, 1, 1, 2, 3] }]);
    const marks = new TireMarks(new THREE.Scene()), s = setup(marks);
    for (let z = 0; z <= 2; z++) s.run(z, true);
    drawnSurface.remove('most');
    expect(marks.count).toBe(4);
    expect(marks.mesh.geometry.getAttribute('position').getY(0)).toBeCloseTo(3.068, 3);
  });
});

describe('přednost před vozovkou', () => {
  it('posun ke kameře se vloží do shaderu této verze three.js', () => {
    const shader = { vertexShader: THREE.ShaderLib.basic.vertexShader };
    liftMarks(shader);
    expect(shader.vertexShader).toContain('mray * min(');
  });
});
