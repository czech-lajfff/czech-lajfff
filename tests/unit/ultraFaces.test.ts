import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ARCHETYPES, BODIES } from '../../src/people/archetypes';
import { generatePerson, isWardrobeColor } from '../../src/people/generator';
import { okLab, okLabHex } from '../../src/people/okLab';
import { PART } from '../../src/people/rig';
import { muteColor, streetPalette } from '../../src/people/streetColors';
import { personFeatures } from '../../src/people/ultra/UltraCrowd';
import { splitFingertips } from '../../src/people/ultra/ultraFingers';
import { FINGER_ENDS, ULTRA_BONES, ultraBone } from '../../src/people/ultra/ultraRig';
import { INNER_HAIR, withStrands } from '../../src/people/ultra/ultraHairStrands';
import { clothingColour } from '../../src/missions/policeSearchLogic';

const people = Array.from({ length: 1500 }, (_, i) => generatePerson(i, { temp: [28, 14, -2][i % 3] }));
const chroma = (c: number) => { const [, a, b] = okLab(c); return Math.hypot(a, b); };

describe('obličeje lidí v Ultra', () => {
  const traits = people.map((p) => ({ body: BODIES[ARCHETYPES[p.arch].body], face: personFeatures(p.arch, p.scale, p.palette).face }));
  it('rysy jsou v mezích, vousy mají jen dospělí muži a brýle nosí jen část lidí', () => {
    for (const { body, face } of traits) {
      for (const k of ['jaw', 'chin', 'nose', 'noseWidth', 'noseLength', 'cheeks', 'lips', 'width', 'height', 'brows'] as const) expect(Math.abs(face[k])).toBeLessThanOrEqual(body.kind === 'child' ? 0.4 : 1);
      expect(face.lids).toBeLessThan(0.12);
      if (body.kind !== 'adult') expect(face.age).toBe(0);
      if (body.female || body.kind === 'child') expect([face.beard, face.beardCut]).toEqual([0, 'full']);
    }
    const share = (kind: string) => { const t = traits.filter((q) => q.body.kind === kind); return t.filter((q) => q.face.glasses).length / t.length; };
    expect(share('adult')).toBeGreaterThan(0.2); expect(share('adult')).toBeLessThan(0.33);
    expect(share('senior')).toBeGreaterThan(0.4); expect(share('child')).toBeLessThan(0.2);
    expect(new Set(traits.map((q) => q.face.beardCut)).size).toBe(3);
  });
  it('sousedé v davu nemají stejnou tvář', () => {
    const men = traits.filter((q) => !q.body.female && q.body.kind === 'adult').slice(0, 24).map((q) => [q.face.jaw, q.face.chin, q.face.nose, q.face.noseWidth, q.face.cheeks, q.face.width]);
    for (let i = 1; i < men.length; i++) expect(Math.hypot(...men[i].map((v, k) => v - men[i - 1][k]))).toBeGreaterThan(0.2);
  });
});

describe('barvy oblečení na ulici v Ultra', () => {
  it('ztlumená barva si nechá tón i jméno, kterým ji popisuje mise', () => {
    for (const p of people) for (const part of [PART.TOP, PART.BOTTOM, PART.SHOES]) for (const keep of [0.3, 0.4, 0.5, 0.8]) {
      const c = p.palette[part], m = muteColor(c, keep);
      expect(clothingColour(m)).toBe(clothingColour(c));
      expect(chroma(m)).toBeLessThanOrEqual(chroma(c) + 0.004);
    }
  });
  it('většina lidí je tlumená, výrazné barvy zůstanou menšině; kůže, vlasy a shodné díly drží', () => {
    let loud = 0, before = 0;
    for (const p of people) {
      const s = streetPalette(p.palette);
      expect(s).toEqual(streetPalette(p.palette));
      for (const k of [PART.SKIN, PART.HAIR, PART.ACCENT]) expect(s[k]).toBe(p.palette[k]);
      expect(s[PART.SLEEVE] === s[PART.SKIN]).toBe(p.palette[PART.SLEEVE] === p.palette[PART.SKIN]);
      if (p.palette[PART.SHIN] === p.palette[PART.BOTTOM]) expect(s[PART.SHIN]).toBe(s[PART.BOTTOM]);
      if (chroma(p.palette[PART.TOP]) > 0.12) before++;
      if (chroma(s[PART.TOP]) > 0.12) loud++;
    }
    expect(before).toBeGreaterThan(100); expect(loud).toBeLessThan(before * 0.35); expect(loud).toBeGreaterThan(0);
  });
  it('dres ani uniforma se nezmění', () => {
    const p = people[0].palette.slice(); p[PART.TOP] = 0xe2d621; p[PART.BOTTOM] = 0x263545;
    expect(isWardrobeColor(0xe2d621)).toBe(false);
    expect([streetPalette(p)[PART.TOP], streetPalette(p)[PART.BOTTOM]]).toEqual([0xe2d621, 0x263545]);
  });
  it('převod OKLab tam a zpět', () => { for (const c of [0xc8352e, 0x2f6fb0, 0xf2f2f0, 0x1c1c1e]) expect(Math.abs(okLabHex(...okLab(c)) - c) % 0x10000).toBeLessThan(0x202); });
});

it('volné prameny přibudou do stejné sítě, drží hlavu a leží u ní', () => {
  // náhradní „účes“: kopule nad očima, otevřená vpředu
  const g = new THREE.SphereGeometry(0.09, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.6).translate(0, 1.7, 0), n = g.getAttribute('position').count;
  g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(n * 4).fill(4), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(n * 4).fill(63), 4, true)); g.setAttribute('aMeta', new THREE.BufferAttribute(new Uint8Array(n * 4).fill(2), 4));
  const out = withStrands(g, new Uint8Array(n).map((_, i) => (g.getAttribute('position').getZ(i) > 0.07 ? 0 : 255)), { rx: 0.075, rz: 0.09, z: 0, ears: 0.08, top: 1.79, eye: 1.68, eyeX: 0.031, eyeZ: 0.08, chin: 1.58 }, true);
  const p = out.getAttribute('position'), w = out.getAttribute('skinWeight'), e = out.getAttribute('aEdge').array;
  // celá kopule je blízko vrcholu, kde se odstávající vlásky vynechávají; skutečné účesy hlídá ultraHairCrown.test.ts
  expect(p.count).toBeGreaterThan(n + 300); expect(p.count).toBeLessThan(n + 1500);
  for (let i = 0; i < p.count; i++) {
    expect([p.getX(i), p.getY(i), p.getZ(i)].every(Number.isFinite)).toBe(true);
    expect(e[i] === 255).toBe(i >= n); if (i < n) expect(e[i]).toBeLessThanOrEqual(INNER_HAIR);
    if (i >= n) { expect(w.getX(i)).toBe(1); expect(Math.hypot(p.getX(i), p.getY(i) - 1.7, p.getZ(i))).toBeLessThan(0.16); expect(out.getAttribute('aMeta').getX(i)).toBe(2); }
  }
});

it('poslední články prstů: váhy vrcholu se nezmění a nový kloub leží mezi prostředním kloubem a špičkou', () => {
  // náhradní prst podél osy y s kloubem v počátku
  const n = 21, g = new THREE.BufferGeometry(), tips = ultraBone('L_FINGERTIPS'), rest = ULTRA_BONES.map(() => [0, 0, 0]);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, (_, i) => [0, -0.05 * i / (n - 1), 0]).flat()), 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(Array.from({ length: n }, () => [tips, 0, 0, 0]).flat()), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(Array.from({ length: n }, () => [255, 0, 0, 0]).flat()), 4, true));
  splitFingertips(g, rest, { L: [1, 0, 0], R: [1, 0, 0] });
  const w = g.getAttribute('skinWeight'), b = g.getAttribute('skinIndex'), end = (i: number) => [0, 1, 2, 3].reduce((s, c) => s + (b.getComponent(i, c) === FINGER_ENDS[0] ? w.getComponent(i, c) : 0), 0);
  for (let i = 0; i < n; i++) expect([0, 1, 2, 3].reduce((s, c) => s + w.getComponent(i, c), 0)).toBeCloseTo(1, 2);
  expect(end(0)).toBe(0); expect(end(n - 1)).toBe(1);
  for (let i = 1; i < n; i++) expect(end(i)).toBeGreaterThanOrEqual(end(i - 1));
  expect(rest[FINGER_ENDS[0]][1]).toBeLessThan(-0.015); expect(rest[FINGER_ENDS[0]][1]).toBeGreaterThan(-0.035);
});
