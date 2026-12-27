// Cisterna u zásahu: otevřené dveře kabiny a vytažené rolety v Ultra i v běžné kvalitě.
import { inStages } from '../lib/inStages';
import { Box3, type BufferGeometry } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { carBodyGeometry } from '../../src/vehicles/carGeometry';
import { BODY_SPECS, OPEN_TENDER } from '../../src/vehicles/carSpecs';
import { VehicleManager } from '../../src/vehicles/Vehicles';
import { packShell, type ShellLevel } from '../../src/vehicles/ultra/shellPack';

const spec = BODY_SPECS.fire;
/** nejširší místo přední části kabiny vlevo a vpravo; zrcátka vynechá výška pod okny */
function doorReach(p: ArrayLike<number>): [number, number] {
  let left = 0, right = 0;
  for (let i = 0; i < p.length; i += 3) if (p[i + 2] > spec.axleZ && p[i + 1] > 0.75 && p[i + 1] < 1.35) { left = Math.max(left, p[i]); right = Math.max(right, -p[i]); }
  return [left, right];
}
function finite(a: ArrayLike<number>) {
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false;
  return true;
}

describe('otevřená cisterna', () => {
  const levels: [ShellLevel, number][] = [['near', 55_000], ['mid', 7_500], ['far', 1_200]];
  for (const [level, extra] of levels) inStages(`${level} – v Ultra má dveře odklopené na obou stranách a drží strop trojúhelníků`, 2, function* () {
    const shut = packShell('fire', level);
    yield;
    const open = packShell(OPEN_TENDER, level);
    expect(open.body).toBe(OPEN_TENDER);
    expect(finite(open.solid.position) && finite(open.solid.normal) && finite(open.glass.position)).toBe(true);
    const added = (open.solid.index.length - shut.solid.index.length) / 3;
    expect(added, level).toBeGreaterThan(0); expect(added, level).toBeLessThan(extra);
    const box = new Box3().setFromArray(open.solid.position), was = new Box3().setFromArray(shut.solid.position);
    expect(box.min.y).toBeCloseTo(was.min.y, 2); expect(box.max.y).toBeCloseTo(was.max.y, 2);
    const [l, r] = doorReach(open.solid.position);
    // hrubý model z dálky nechává dveře zavřené
    if (level !== 'far') for (const w of [l, r]) { expect(w, level).toBeGreaterThan(spec.width / 2 + 0.6); expect(w, level).toBeLessThan(spec.width / 2 + 1.5); }
  });

  it('v běžné kvalitě se dveře odklápějí stejně a bez zásahu jsou zavřené', () => {
    const make = (lod: 0 | 1, open: boolean): BufferGeometry => carBodyGeometry(spec, lod, '#aa1111', true, 'intact', lod, open);
    for (const lod of [0, 1] as const) {
      const shut = make(lod, false), open = make(lod, true), p = open.getAttribute('position').array;
      expect(finite(p)).toBe(true);
      expect(p.length / 9).toBeLessThan(lod ? 500 : 1_800);
      for (const w of doorReach(p)) { expect(w).toBeGreaterThan(spec.width / 2 + 0.6); expect(w).toBeLessThan(spec.width / 2 + 1.5); }
      for (const w of doorReach(shut.getAttribute('position').array)) expect(w).toBeLessThan(spec.width / 2 + 0.3);
    }
  });

  it('odstavená cisterna u zásahu má majáky a výstražná světla, ostatní nesvítí', () => {
    const lampsOf = (v: object): Record<string, number> => (VehicleManager.prototype as unknown as { lampsOf(v: object): Record<string, number> }).lampsOf.call(
      Object.assign(Object.create(VehicleManager.prototype), { lamps: {}, running: () => false, dark: () => 1, ctx: { rig: { firstPerson: false } } }), v);
    const truck = { kind: 'van', speed: 0, blink: 0, beacons: true, beaconTime: 0.05, braking: true, damage: { hazards: true } };
    const now = vi.spyOn(performance, 'now');
    const seen = Array.from({ length: 20 }, (_, i) => { now.mockReturnValue(i * 100); return { ...lampsOf({ ...truck, beaconTime: i / 10 }) }; });
    now.mockRestore();
    expect(seen.some((l) => l.beacon > 0)).toBe(true);
    expect(seen.some((l) => l.left > 0 && l.right > 0)).toBe(true);
    for (const l of seen) expect([l.head, l.tail, l.day, l.brake, l.reverse, l.power, l.own]).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(lampsOf({ ...truck, beacons: false }).beacon).toBe(0);
  });
});
