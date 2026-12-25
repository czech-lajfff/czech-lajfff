import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SUN_PEAK, SkyColors, airMass, shadowStrength, snapShadow, sunLight, vehicleLights } from '../../src/world/skyLight';
import { solarPosition } from '../../src/city/sun';

const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

describe('přímé světlo Slunce', () => {
  it('vzduchová hmota: v zenitu 1, u obzoru asi 38', () => {
    expect(airMass(90)).toBeCloseTo(1, 2);
    expect(airMass(30)).toBeCloseTo(2, 1);
    expect(airMass(0)).toBeGreaterThan(35);
    expect(airMass(0)).toBeLessThan(40);
  });
  it('s výškou sílí a bělá, pod obzorem nesvítí', () => {
    const c = new THREE.Color();
    let last = -1, blue = -1;
    for (let e = 0; e <= 90; e += 1) {
      const i = sunLight(e, c);
      expect(i).toBeGreaterThan(last);
      expect(c.b).toBeGreaterThan(blue);
      last = i; blue = c.b;
    }
    expect(last).toBeCloseTo(SUN_PEAK, 2);
    expect(sunLight(5, c)).toBeGreaterThan(SUN_PEAK * 0.4);
    expect(c.r).toBeGreaterThan(c.b * 1.5);
    for (const e of [-0.6, -5, -40]) expect(sunLight(e, c)).toBe(0);
  });
  it('přes celý den bez skoku v síle, barvě ani v okolním světle (červen i prosinec, po minutě)', () => {
    const c = new THREE.Color(), prev = new THREE.Color(), k = new SkyColors();
    for (const [m, d] of [[5, 15], [11, 15]]) {
      let i0 = NaN, a0 = NaN;
      for (let t = 0; t < 24 * 60; t++) {
        const e = (solarPosition(2026, m, d, t / 60).elevation * 180) / Math.PI;
        const i = sunLight(e, c), a = k.at(e).ambient * lum(k.sky);
        if (t) {
          expect(Math.abs(i - i0)).toBeLessThan(0.08);
          expect(Math.abs(a - a0)).toBeLessThan(0.02);
          expect(Math.abs(c.b - prev.b)).toBeLessThan(0.03);
        }
        i0 = i; a0 = a; prev.copy(c);
      }
    }
  });
});

describe('barvy oblohy', () => {
  it('okolní světlo směrem k noci slábne, ale nezhasne', () => {
    const k = new SkyColors();
    let last = Infinity;
    for (let e = 90; e >= -90; e -= 1) {
      const a = k.at(e).ambient * lum(k.sky);
      expect(a).toBeLessThanOrEqual(last + 1e-9);
      last = a;
    }
    expect(last).toBeGreaterThan(0.2);
  });
  it('ve dne je okolní světlo skoro neutrální, v modré hodince modré', () => {
    const k = new SkyColors();
    expect(k.at(45).sky.b / k.sky.r).toBeLessThan(1.2);
    expect(k.at(-7).sky.b / k.sky.r).toBeGreaterThan(2);
    expect(k.at(1).glowK).toBeGreaterThan(0.9);
    expect(k.at(40).glowK).toBe(0);
    // soumrak slábne postupně: v červnu (−16,5°) záře na severu zůstává, v astronomické noci není
    const glow = [-1, -5, -9, -12, -16.5, -18].map((e) => k.at(e).glowK);
    for (let i = 1; i < glow.length; i++) expect(glow[i]).toBeLessThan(glow[i - 1]);
    expect(glow[4]).toBeGreaterThan(0.1);
    expect(glow[5]).toBe(0);
  });
});

describe('stínová kamera', () => {
  const dir = new THREE.Vector3(0.5, 0.6, -0.4).normalize(), texel = 180 / 1024;
  /** souřadnice bodu v rovině stínové mapy */
  const plane = (p: THREE.Vector3) => {
    const x = new THREE.Vector3(0, 1, 0).cross(dir).normalize(), y = dir.clone().cross(x);
    return [p.dot(x) / texel, p.dot(y) / texel];
  };
  it('posouvá se jen o celé texely a drží se hráče', () => {
    const c = new THREE.Vector3(1e6, 0, 0), f = new THREE.Vector3(812.3, 5, -2401.7);
    snapShadow(c, f, dir, texel);
    expect(c.distanceTo(f)).toBe(0);
    const [x0, y0] = plane(c);
    for (let i = 1; i < 300; i++) {
      f.set(812.3 + i * 0.037, 5 + Math.sin(i) * 0.2, -2401.7 + i * 0.021);
      snapShadow(c, f, dir, texel);
      const [x, y] = plane(c);
      expect(Math.abs(x - x0 - Math.round(x - x0))).toBeLessThan(1e-4);
      expect(Math.abs(y - y0 - Math.round(y - y0))).toBeLessThan(1e-4);
      expect(c.distanceTo(f)).toBeLessThan(texel);
    }
  });
  it('po teleportu skočí rovnou k hráči', () => {
    const c = new THREE.Vector3(0, 0, 0), f = new THREE.Vector3(3000, 10, 100);
    snapShadow(c, f, dir, texel);
    expect(c.equals(f)).toBe(true);
  });
  it('osnova odpovídá stínové kameře three.js', () => {
    const cam = new THREE.OrthographicCamera(-90, 90, 90, -90, 1, 600);
    cam.position.copy(dir).multiplyScalar(300); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), x = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    expect(right.distanceTo(x)).toBeLessThan(1e-6);
  });
});

it('světla vozidel: noc a mlha', () => {
  expect(vehicleLights(0, false)).toBe(0);
  expect(vehicleLights(0, true)).toBe(0.6);
  expect(vehicleLights(1, true)).toBe(1);
});

it('stíny podle výšky: na zemi a vyhlídkách plné, v letadle od 130 m žádné', () => {
  for (const h of [-5, 0, 60, 90]) expect(shadowStrength(h)).toBe(1);
  expect(shadowStrength(110)).toBeCloseTo(0.5, 6);
  for (const h of [130, 150, 600]) expect(shadowStrength(h)).toBe(0);
});
