import { expect, it } from 'vitest';
import { ART_PROFILE, MODEL_CAPS, TRAM_TYPES, articulatedTramLods, tramForTrip, tramForLine, tramGeometry } from '../../src/transit/models';
import { COACHES, COACH_PARTS } from '../../src/vehicles/ultra/coachTypes';
import { SIGN_H, signZ } from '../../src/vehicles/ultra/coach';
import { MAT } from '../../src/vehicles/ultra/parts';
import { triCount } from '../../src/vehicles/colorGeo';
import * as THREE from 'three';

it('retro linka a devítka dostanou svůj typ; ostatní linky střídají doložené rodiny', () => {
  for (const draw of [0, 0.24, 0.43, 0.86]) {
    expect(tramForLine('23', draw)).toBe('short');
    expect(tramForLine('9', draw)).toBe('modern');
  }
  expect(tramForLine('25', 0.24)).toBe('kt8');
  expect(tramForLine('17', 0.24)).toBe('modern');
  expect(tramForLine('17', 0.86)).toBe('short');
});
it('moderní vůz a KT8 respektují rozpočet v obou úrovních detailu', () => {
  for (const kind of ['kt8', 'modern'] as const) for (const lod of [0, 1] as const)
    expect(triCount(tramGeometry(kind, lod))).toBeLessThanOrEqual(MODEL_CAPS.tram[lod]);
});

it('na dvanáctce připadá moderní vůz aspoň na jedno ze tří pořadí v každém směru', () => {
  for (const dir of [0, 1]) {
    const fleet = [0, 1, 2].map(i => tramForTrip('12', dir, i, 0.8));
    expect(fleet.filter(kind => kind === 'modern')).toHaveLength(1);
    expect([2, 1, 0].map(i => tramForTrip('12', dir, i, 0.8)).reverse()).toEqual(fleet);
  }
});

it('moderní vůz má 30,8 m, čtyři články a podvozek pod každým z nich', () => {
  expect(TRAM_TYPES.modern.carLength).toBe(30.8);
  expect(COACH_PARTS.modern).toHaveLength(4);
  expect(COACH_PARTS.modern.at(-1)!.to).toBeCloseTo(30.8, 5);
  for (const { key } of COACH_PARTS.modern) expect(COACHES[key].bogies).toHaveLength(1);
  for (const lod of [0, 1] as const) {
    const g = tramGeometry('modern', lod);
    g.computeBoundingBox();
    expect(g.boundingBox!.max.z - g.boundingBox!.min.z).toBeCloseTo(30.8, 0);
  }
});

it('číslo linky stojí 2 až 4 cm před čelem a vzadu zůstávají koncová světla', () => {
  const tail = new THREE.Color('#c4161c');
  for (const kind of ['modern', 'kt8'] as const) {
    const type = TRAM_TYPES[kind], face = type.carLength / 2 - ART_PROFILE[kind].sb;
    const gap = type.sign[1] - face;
    expect(gap, `${kind} střední`).toBeGreaterThanOrEqual(0.02);
    expect(gap, `${kind} střední`).toBeLessThanOrEqual(0.04);
    const g = tramGeometry(kind, 0), pos = g.getAttribute('position'), col = g.getAttribute('color');
    let rear = 0;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(col.getX(i) - tail.r) < 0.02 && Math.abs(col.getY(i) - tail.g) < 0.02 && Math.abs(col.getZ(i) - tail.b) < 0.02 && pos.getZ(i) < -type.carLength / 2 + 1.2) rear++;
    }
    expect(rear, `${kind} zadní světla`).toBeGreaterThan(0);
    const spec = COACHES[COACH_PARTS[kind][0].key], z = signZ(spec), n = spec.front!;
    const lean = (y: number) => {
      const t = Math.max(0, (y - n.screen[0]) / (spec.roof - n.screen[0]));
      return n.rake * t * (0.72 + 0.28 * t);
    };
    const bottom = spec.half - lean(n.sign! - SIGN_H / 2);
    expect(z - bottom, `${kind} Ultra spodek`).toBeGreaterThanOrEqual(0.015);
    expect(z - bottom, `${kind} Ultra spodek`).toBeLessThanOrEqual(0.03);
    expect(z - (spec.half - lean(n.sign!)), `${kind} Ultra střed`).toBeGreaterThan(0.02);
  }
  expect(TRAM_TYPES.short.sign[1] - (TRAM_TYPES.short.carLength / 2 - 0.3)).toBeCloseTo(0.03, 5);
});

it('zdálky se moderní vůz ani KT8 nepřemění na jiný vůz', () => {
  for (const kind of ['modern', 'kt8'] as const) {
    const { lod1, far } = articulatedTramLods(kind);
    expect(far).toBe(lod1);
    expect(far.getAttribute('position').array).toEqual(tramGeometry(kind, 1).getAttribute('position').array);
    expect(far.getAttribute('color').array).toEqual(tramGeometry(kind, 1).getAttribute('color').array);
  }
});

it('moderní vůz má jeden lak bez pruhu a světlého vršku ve všech úrovních detailu', () => {
  const light = ['#efe4cc', '#eef0f0', '#bbc2c8'].map((c) => new THREE.Color(c));
  for (const lod of [0, 1] as const) {
    const g = tramGeometry('modern', lod), pos = g.getAttribute('position'), col = g.getAttribute('color');
    let found = 0;
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0.3 && Math.abs(pos.getX(i)) > 1 && light.some((c) => Math.abs(col.getX(i) - c.r) < 0.02 && Math.abs(col.getY(i) - c.g) < 0.02 && Math.abs(col.getZ(i) - c.b) < 0.02)) found++;
    expect(found, `lod ${lod}`).toBe(0);
  }
  for (const { key } of COACH_PARTS.modern) {
    const c = COACHES[key];
    expect([c.low, c.high, c.stripe]).toEqual([MAT.LAK_RED, MAT.LAK_RED, undefined]);
  }
});

it('běžnému článkovému spoji nepřibude druhá instance ani v jiném pořadí', () => {
  for (const line of ['3', '12', '17', '25']) for (const slot of [0, 1, 2]) {
    expect(TRAM_TYPES[tramForTrip(line, 0, slot, 0.24)].cars).toBe(1);
    expect(['short', 'modern']).toContain(tramForTrip(line, 0, slot, 0.86));
  }
});
