import { readFileSync } from 'node:fs';
import { Color, ShaderLib, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { dogCoat } from '../../src/city/dogCoats';
import { DogBatch } from '../../src/city/dogBatch';
import { leashDip, leashRing } from '../../src/city/dogLeash';
import { LEASH, leashSag } from '../../src/city/dogLogic';
import { DogPose, dogHeight, dogStride, newDogMotion, stepDogMotion, trotSpeed } from '../../src/city/dogPose';
import { DOG_BONES, DOG_TYPES, dogForm } from '../../src/city/dogRig';
import { DOG_PART, parseDogs } from '../../src/city/ultraDogData';
import { furMaterial, selectDogs, ULTRA_DOGS } from '../../src/city/ultraDogs';

const PAWS = ['flPaw', 'frPaw', 'hlPaw', 'hrPaw'].map((n) => DOG_BONES.indexOf(n as (typeof DOG_BONES)[number]));
const file = readFileSync('public/people-ultra/dogs.bin'), data = parseDogs(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer);

describe.each(DOG_TYPES)('pes %s', (type) => {
  const form = dogForm(type), h = dogHeight(form);
  it('ve stoji je v klidové póze a vedle člověka kluše jen malý', () => {
    const p = new DogPose().solve(form, newDogMotion());
    form.bones.forEach((b, i) => { if (DOG_BONES[i].startsWith('tail') || i < 4) return; for (let k = 0; k < 3; k++) expect(Math.abs(p.at[i * 3 + k] - b[k])).toBeLessThan(0.004 + h * 0.012); });
    expect(trotSpeed(h) < 1.3).toBe(h < 0.4);
  });
  it.each([1.3, 2.8])('při %s m/s tlapka ve stoji neklouže a žádná nejde pod zem', (v) => {
    const m = newDogMotion(), p = new DogPose(), dt = 1 / 60, last = new Float32Array(4);
    let slip = 0, planted = 0;
    for (let f = 0; f < 240; f++) {
      stepDogMotion(m, type, v * dt, dt, false, true, false); p.solve(form, m);
      PAWS.forEach((b, i) => {
        const y = p.at[b * 3 + 1] - form.bones[b][1], z = p.at[b * 3 + 2] + v * dt * f;
        expect(y).toBeGreaterThan(-0.012 * (h / 0.5) - 0.004);
        if (f > 90 && y < h * 0.008 && Math.abs(z - last[i]) < v * dt * 0.9) { slip += Math.abs(z - last[i]); planted++; }
        last[i] = z;
      });
    }
    expect(planted).toBeGreaterThan(120);
    // ujede nejvýš desetinu toho, co by tlapka bez kroku
    expect(slip / planted).toBeLessThan(v * dt * 0.2);
  });
  it('sedne si, až páníček chvíli stojí, a vstane při prvním kroku; nic nezajede pod zem', () => {
    const m = newDogMotion(), p = new DogPose();
    for (let i = 0; i < 60; i++) stepDogMotion(m, type, 0, 1 / 60, false, true, false);
    expect(m.sit).toBe(0);
    for (let i = 0; i < 240; i++) stepDogMotion(m, type, 0, 1 / 60, false, true, false);
    expect(m.sit).toBeGreaterThan(0.9);
    p.solve(form, m);
    const hip = DOG_BONES.indexOf('pelvis');
    expect(p.at[hip * 3 + 1]).toBeLessThan(form.bones[hip][1] * 0.65);
    for (let i = 0; i < DOG_BONES.length; i++) expect(p.at[i * 3 + 1]).toBeGreaterThan(0.004);
    for (let i = 0; i < 30; i++) stepDogMotion(m, type, 1.3 / 60, 1 / 60, false, true, false);
    expect(m.sit).toBeLessThan(0.1);
  });
  it('při očichávání má čenich těsně nad zemí', () => {
    const m = { ...newDogMotion(), sniff: 1 }, out = { x: 0, y: 0, z: 0 };
    for (let t = 0; t < 2; t += 0.05) { new DogPose().solve(form, { ...m, time: t }).point(DOG_BONES.indexOf('head'), form.nose.at, out); expect(out.y).toBeGreaterThan(0); expect(out.y).toBeLessThan(h * 0.42); }
  });
  it('podrobná síť má 4 až 6 tisíc trojúhelníků, platné váhy a oči i obojek', () => {
    const g = data[type].geometry, tris = g.getIndex()!.count / 3, w = g.getAttribute('skinWeight'), n = g.getAttribute('position').count;
    expect(tris).toBeGreaterThan(4000); expect(tris).toBeLessThanOrEqual(6000);
    for (let i = 0; i < n; i++) expect(Math.abs(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) - 1)).toBeLessThan(0.01);
    const ix = g.getIndex()!; for (let i = 0; i < ix.count; i++) expect(ix.getX(i)).toBeLessThan(n);
    expect(new Set(Array.from(g.getAttribute('aShell').array))).toEqual(new Set([0, 0.5, 1, ...Object.values(DOG_PART)]));
    g.computeBoundingBox(); expect(g.boundingBox!.min.y).toBeGreaterThan(-0.004); expect(g.boundingBox!.max.y).toBeGreaterThan(h);
  });
  it('každá barva má tmavou, hlavní a světlou', () => { for (let i = 0; i < 5; i++) expect(new Set(Object.values(dogCoat(type, i))).size).toBe(3); });
});

it('jednoduchý pes stojí nejvýš o 200 trojúhelníků víc než dřívějších 300 (14 dílů a vodítko) a zdálky míň dílů', () => {
  const b = new DogBatch(), f = dogForm('shepherd'), p = new DogPose().solve(f, newDogMotion()), count = (far: boolean) => {
    b.begin(); b.animal(0, 0, 0, 0, f, p, dogCoat('shepherd', 0), 'shepherd', far); b.leash({ x: 0, y: 1, z: 0 }, { x: 1, y: 0.5, z: 0 }, 0.2); return b.mesh.count * b.mesh.geometry.getAttribute('position').count / 3;
  };
  expect(count(false)).toBeLessThanOrEqual(500); expect(count(true)).toBeLessThan(count(false));
});

it('krok roste s výškou i rychlostí', () => {
  expect(dogStride(0.6, 1.3)).toBeGreaterThan(dogStride(0.25, 1.3)); expect(dogStride(0.6, 2)).toBeGreaterThan(dogStride(0.6, 1));
});

it('podrobných psů je nejvýš šest a mezi 15 a 17,5 m se nepřepínají', () => {
  const all = Array.from({ length: 10 }, (_, i) => ({ key: i, dist: 3 + i }));
  expect(selectDogs(all, () => false)).toEqual([0, 1, 2, 3, 4, 5]);
  expect(selectDogs([{ key: 1, dist: 16 }], () => false)).toEqual([]);
  expect(selectDogs([{ key: 1, dist: 16 }], () => true)).toEqual([1]);
  expect(ULTRA_DOGS.leave - ULTRA_DOGS.enter).toBeGreaterThanOrEqual(2);
});

it('vodítko se prověsí a napnuté je rovné', () => { expect(leashSag(0.9)).toBeGreaterThan(0.2); expect(leashSag(LEASH - 0.05)).toBeLessThan(0.2); expect(leashSag(2)).toBe(0); });

it('srst: derivace jsou mimo podmínky a proměnné mají obě strany', () => {
  const m = furMaterial({ base: new Color(), dark: new Color(), light: new Color() }, { value: 1 }), sh = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(sh, null as unknown as WebGLRenderer);
  const own = sh.fragmentShader.slice(sh.fragmentShader.indexOf('float px ='), sh.fragmentShader.indexOf('diffuseColor.rgb = mix(coat'));
  expect(own.match(/fwidth/g)).toHaveLength(1); expect(own.indexOf('fwidth')).toBeLessThan(own.indexOf('if ('));
  for (const v of ['vLook', 'vRest', 'vShell']) for (const g of [sh.vertexShader, sh.fragmentShader]) expect(g).toMatch(new RegExp(`varying [^;]*${v}`));
});

describe.each(DOG_TYPES)('vodítko %s', (type) => {
  const form = dogForm(type), tail = form.bones[DOG_BONES.indexOf('tailA')][2], P = data[type].geometry.getAttribute('position'), sh = data[type].geometry.getAttribute('aShell');
  /** nejvyšší bod těla nad místem (klidová póza); mimo tělo −1 */
  const above = (x: number, z: number) => { let y = -1; for (let i = 0; i < P.count; i++) if (sh.getX(i) < 0.01 && Math.hypot(P.getX(i) - x, P.getZ(i) - z) < 0.012) y = Math.max(y, P.getY(i)); return y; };
  // pes jde vedle páníčka vpředu, u dění těsně u nohy, doběhl dopředu, zůstal pozadu
  it.each([[-0.5, 0.82, -0.62], [-0.25, 0.82, -0.12], [0, 0.82, -0.9], [-0.1, 0.82, -0.8], [0.45, 0.82, 0.5]])('z ruky %s, %s, %s neprojde hřbetem a drží se obojku', (x, y, z) => {
    const p = new DogPose().solve(form, newDogMotion()), hand = { x, y, z }, ring = { x: 0, y: 0, z: 0 };
    leashRing(form, p, hand, ring);
    expect(Math.hypot(ring.x, ring.y - form.collar.at[1], ring.z - form.collar.at[2])).toBeLessThan(form.collar.r[1] + 0.02);
    const sag = leashDip(form, p, hand, ring);
    for (let i = 1; i < 18; i++) {
      const t = i / 20, lx = x + (ring.x - x) * t, ly = y + (ring.y - y) * t - 4 * sag * t * (1 - t), lz = z + (ring.z - z) * t, top = above(lx, lz);
      // vztyčený ocas se nehlídá: protne ho jen vodítko vedené přesně zezadu
      if (Math.abs(lx) < form.size.wide * 0.9 && lz > tail + 0.03) expect(ly, `bod ${i}`).toBeGreaterThan(top - 0.01);
      expect(ly).toBeGreaterThan(0.02);
    }
  });
  it('těsně u nohou oblouk neklesne pod obojek', () => {
    const p = new DogPose().solve(form, newDogMotion()), hand = { x: -0.25, y: 0.82, z: form.collar.at[2] - 0.2 }, ring = { x: 0, y: 0, z: 0 };
    leashRing(form, p, hand, ring);
    const sag = leashDip(form, p, hand, ring);
    for (let t = 0; t <= 1; t += 0.05) expect(hand.y + (ring.y - hand.y) * t - 4 * sag * t * (1 - t)).toBeGreaterThan(ring.y - 0.001);
  });
  it('průvěs se při pohybu ruky nemění skokem', () => {
    const p = new DogPose().solve(form, newDogMotion()), ring = { x: 0, y: 0, z: 0 };
    let last = NaN;
    for (let i = 0; i <= 200; i++) { const hand = { x: -0.7 + i * 0.007, y: 0.82, z: -0.75 }; leashRing(form, p, hand, ring); const sag = leashDip(form, p, hand, ring); if (i) expect(Math.abs(sag - last)).toBeLessThan(0.03); last = sag; }
  });
});
