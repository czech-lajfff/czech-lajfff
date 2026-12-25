import { expect, it } from 'vitest';
import { ART_PROFILE, MODEL_CAPS, TRAM_TYPES, tramForTrip, tramForLine, tramGeometry } from '../../src/transit/models';
import { COACHES, COACH_PARTS } from '../../src/vehicles/ultra/coachTypes';
import { SIGN_H, signZ } from '../../src/vehicles/ultra/coach';
import { MAT } from '../../src/vehicles/ultra/parts';
import { triCount } from '../../src/vehicles/colorGeo';
import * as THREE from 'three';

it('retro linka a devítka dostanou svůj typ; ostatní linky střídají doložené rodiny', () => {
  for (const draw of [0, 0.24, 0.43, 0.86]) {
    expect(tramForLine('23', draw)).toBe('short');
    expect(tramForLine('9', draw)).toBe('15t');
  }
  expect(tramForLine('25', 0.24)).toBe('kt8');
  expect(tramForLine('17', 0.24)).toBe('articulated');
  expect(tramForLine('17', 0.86)).toBe('short');
});
it('tříčlánkové vozy respektují rozpočet v obou úrovních detailu', () => {
  for (const kind of ['kt8', '15t'] as const) for (const lod of [0, 1] as const)
    expect(triCount(tramGeometry(kind, lod))).toBeLessThanOrEqual(MODEL_CAPS.tram[lod]);
});

it('na dvanáctce připadá nový typ na jedno ze tří pořadí v každém směru', () => {
  for (const dir of [0, 1]) {
    const fleet = [0, 1, 2].map(i => tramForTrip('12', dir, i, 0.8));
    expect(fleet.filter(kind => kind === '52t')).toHaveLength(1);
    expect([2, 1, 0].map(i => tramForTrip('12', dir, i, 0.8)).reverse()).toEqual(fleet);
  }
});

it('52T má délku podle DPP v obou úrovních detailu a vejde se do sdílené dávky', () => {
  expect(TRAM_TYPES['52t'].carLength).toBe(31.99);
  for (const lod of [0, 1] as const) {
    const g = tramGeometry('52t', lod);
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(b.max.z - b.min.z).toBeCloseTo(32, 0);
    if (lod === 1) expect(b.max.x - b.min.x).toBeCloseTo(2.5, 1); // obrys bez zrcátek
    expect(triCount(g)).toBeLessThanOrEqual(MODEL_CAPS.tram[lod]);
  }
});

it('číslo linky stojí 2 až 4 cm před čelem a vzadu zůstávají koncová světla', () => {
  const tail = new THREE.Color('#c4161c');
  for (const kind of ['articulated', 'kt8', '15t', '52t'] as const) {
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

it('čelo 15T a 52T má ve střední stejný nátěr jako v Ultra', () => {
  const cream = new THREE.Color('#efe4cc'), yellow = new THREE.Color('#ffbd33'), red = new THREE.Color('#da332e');
  const near = (col: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number, color: THREE.Color) =>
    Math.abs(col.getX(i) - color.r) < 0.02 && Math.abs(col.getY(i) - color.g) < 0.02 && Math.abs(col.getZ(i) - color.b) < 0.02;
  const noseColors = (kind: '52t' | '15t') => {
    const g = tramGeometry(kind, 0), pos = g.getAttribute('position'), col = g.getAttribute('color');
    const front = TRAM_TYPES[kind].carLength / 2 - 0.4;
    let creamN = 0, redN = 0, yellowN = 0;
    for (let i = 0; i < pos.count; i++) {
      if (near(col, i, yellow)) yellowN++;
      if (pos.getZ(i) < front) continue;
      if (near(col, i, cream)) creamN++;
      if (near(col, i, red)) redN++;
    }
    return { creamN, redN, yellowN };
  };
  expect(noseColors('52t').creamN).toBeGreaterThan(4);
  expect(noseColors('52t').redN).toBe(0);
  expect(noseColors('15t').redN).toBeGreaterThan(4);
  expect(noseColors('15t').yellowN).toBe(0);
  const white = new THREE.Color('#eef0f0');
  const band = (dir: 1 | -1) => {
    const g = tramGeometry('15t', 0), pos = g.getAttribute('position'), col = g.getAttribute('color');
    const end = dir * (TRAM_TYPES['15t'].carLength / 2 - 0.15);
    let hit = 0;
    for (let i = 0; i < pos.count; i++) {
      if (dir * pos.getZ(i) < dir * end || pos.getY(i) < 0.80 || pos.getY(i) > 1.08) continue;
      if (near(col, i, white)) hit++;
    }
    return hit;
  };
  expect(band(1), '15T čelo pruh').toBeGreaterThan(4);
  expect(band(-1), '15T záď pruh').toBeGreaterThan(4);
  const face = new THREE.Mesh(tramGeometry('15t', 0));
  face.updateMatrixWorld();
  const hitZ = (origin: THREE.Vector3, dir: THREE.Vector3) => new THREE.Raycaster(origin, dir.normalize()).intersectObject(face)[0]?.point.z;
  expect(hitZ(new THREE.Vector3(0.3, 1.58, 16.702), new THREE.Vector3(0, -0.5, -1)), '15T čelo bez štěrbiny').toBeGreaterThan(15.6);
  expect(hitZ(new THREE.Vector3(0, 0.94, 16.7), new THREE.Vector3(0, 0, -1)), '15T čelo v pásu').toBeGreaterThan(15.6);
  expect(hitZ(new THREE.Vector3(0.3, 1.58, -16.702), new THREE.Vector3(0, -0.5, 1)), '15T záď bez štěrbiny').toBeLessThan(-15.6);
  expect(hitZ(new THREE.Vector3(0, 0.94, -16.7), new THREE.Vector3(0, 0, 1)), '15T záď v pásu').toBeLessThan(-15.6);
  expect(COACHES[COACH_PARTS['52t'][0].key].low).toBe(MAT.LAK_CREAM);
  expect(COACHES[COACH_PARTS['15t'][0].key].low).toBe(MAT.LAK_RED);
});

it('běžnému článkovému spoji nepřibude druhá instance ani v jiném pořadí', () => {
  for (const line of ['3', '12', '17', '25']) for (const slot of [0, 1, 2]) {
    expect(TRAM_TYPES[tramForTrip(line, 0, slot, 0.24)].cars).toBe(1);
    expect(['short', '52t']).toContain(tramForTrip(line, 0, slot, 0.86));
  }
});
