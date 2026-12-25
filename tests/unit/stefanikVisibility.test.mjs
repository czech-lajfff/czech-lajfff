import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BufferGeometry, Float32BufferAttribute, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { depthSteps, recess, views } from '../../tools/ipr-3d/stefanik-visibility.mjs';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { stefanikAxis, stefanikPlan, stefanikProfile } from '../../src/world/stefanikProfile';
import { stefanikDeck, STEFANIK_THICKNESS } from '../../src/world/stefanikDeck';

const sphere = { center: new Vector3(405, 9, -755), radius: 185 };
const path = views(sphere, 450);

describe('Štefánikův most – přesnost perspektivy', () => {
  it('měří rozdíl podél osy kamery i mimo střed obrazu, nezahazuje znaménko ani zlomek kroku', () => {
    for (const [name, far, x, y, d, delta, expected] of [
      ['jih', 4200, 438, 204, 313.77806663, 0.02850833, 1.58338],
      ['dálka', 8773.8, 575, 379, 982.54614903, 0.15099167, 0.79],
    ]) {
      const cam = new PerspectiveCamera(62, 16 / 9, 0.3, far);
      const { eye, target } = path.find(v => v.name === name && !v.t);
      cam.position.set(...eye);
      cam.lookAt(...target);
      cam.updateMatrixWorld();
      const caster = new Raycaster();
      caster.setFromCamera({ x: (x + 0.5) / 640 - 1, y: 1 - (y + 0.5) / 360 }, cam);
      const points = [d, d + delta].map(distance => caster.ray.at(distance, new Vector3()));
      const [a, b] = points.map(p => -p.clone().applyMatrix4(cam.matrixWorldInverse).z);
      const [u, v] = points.map(p => p.project(cam).z);
      const steps = depthSteps(cam.near, cam.far, a, b);
      expect(steps).toBeCloseTo((v - u) * (2 ** 24 - 1) / 2, 7);
      expect(steps).toBeCloseTo(expected, 2);
      expect(depthSteps(cam.near, cam.far, b, a)).toBeCloseTo(-steps, 10);
    }
  });

  it('pixel (438, 204): druhý zásah je již vně půdorysu, výkop pod deskou na něj nedosáhne', () => {
    const data = decodeTerrain(readFileSync('public/data/terrain.bin'));
    const profile = stefanikProfile({ waterLevelAsl: data.waterLevelAsl, heightAt: (x, z) => sampleHeight(data, x, z) });
    const deck = stefanikDeck(profile);
    const cam = new PerspectiveCamera(62, 16 / 9, 0.3, 4200);
    cam.position.set(432, 10, -580);
    cam.lookAt(431, 6, -595);
    cam.updateMatrixWorld();
    const caster = new Raycaster(), hit = new Vector3();
    caster.setFromCamera({ x: 438.5 / 640 - 1, y: 1 - 204.5 / 360 }, cam);
    let distance = Infinity;
    for (let i = 0; i < deck.index.count; i += 3) {
      const tri = [0, 1, 2].map(j => new Vector3().fromBufferAttribute(deck.attributes.position, deck.index.getX(i + j)));
      if (caster.ray.intersectTriangle(...tri, true, hit)) distance = Math.min(distance, hit.distanceTo(cam.position));
    }
    expect(distance).toBeCloseTo(313.778067, 5);
    // Jediný trojúhelník z aktivní sítě #654 + #667, index od 2088,
    // střed (480, −640), krok 1. Nejde o výšku z bilineárního DMR.
    const exterior = [
      new Vector3(312.2315673828125, 9.41639232635498, -873.0169677734375),
      new Vector3(313.3067626953125, 7.856779098510742, -870.6892700195312),
      new Vector3(315.61944580078125, 8.236686706542969, -871.3785400390625),
    ];
    expect(caster.ray.intersectTriangle(...exterior, true, hit)).not.toBeNull();
    expect(hit.distanceTo(cam.position) - distance).toBeCloseTo(0.02850833, 6);
    expect(profile.deckAt(hit.x, hit.z)).toBeNull();
    const r = stefanikAxis.station(hit.x, hit.z) - stefanikPlan.skew * stefanikAxis.lateral(hit.x, hit.z);
    expect(r - stefanikPlan.north).toBeCloseTo(0.00364, 5);
  });

  it('celý rozsah má 2²⁴ hodnot včetně obou konců', () => {
    expect(depthSteps(1, 2, 1, 2)).toBe(2 ** 24 - 1);
    expect(depthSteps(1, 2, 1, 1)).toBe(0);
    for (const args of [[0, 2, 1, 2], [1, 2, 0, 1], [1, 2, 1, 3], [2, 2, 2, 2], [1, Infinity, 1, 2]]) {
      expect(() => depthSteps(...args)).toThrow();
    }
  });

  it('obě dráhy přejdou 10 cm na každou stranu prahu a vracejí se', () => {
    for (const name of ['jih-let', 'dálka-let']) {
      const flight = path.filter(v => v.name === name);
      expect(flight).toEqual([...flight].reverse());
      const distances = flight.map(v => new Vector3(...v.eye).distanceTo(sphere.center) - sphere.radius - 450);
      expect(distances.filter(d => d < 0 && d > -0.15)).toHaveLength(2);
      expect(distances.filter(d => d > 0 && d < 0.15)).toHaveLength(2);
    }
    expect(() => views(sphere, 5000)).toThrow();
  });
});

// Vějíř uvnitř předmostí, výška podloží jen 1 cm pod deskou.
function patch(s, u, size) {
  const pos = [[0, 0], [-1, -1], [-1, 1], [1, 1], [1, -1]].flatMap(([a, b]) => {
    const [x, z] = stefanikAxis.point(s + a * size, u + b * size);
    return [x, 9.99, z];
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1]);
  return g;
}
const trial = g => recess(g, stefanikAxis, stefanikPlan, () => 10, STEFANIK_THICKNESS);

describe('Mezní výkop pod lícem', () => {
  it('zachová obvod, index, půdorys i originál; neklesne pod spodek desky', () => {
    for (const s of [-12, 274]) {
      const g = patch(s, 0, 3);
      const before = g.attributes.position.array.slice(), result = trial(g);
      expect(result.index.array).toEqual(g.index.array);
      expect(g.attributes.position.array).toEqual(before);
      before[1] = 10 - STEFANIK_THICKNESS;
      expect(result.attributes.position.array).toEqual(before);
    }
  });

  it('omezí sklon při úzké základně', () => {
    const p = trial(patch(-12, 0, 0.3)).attributes.position;
    expect(p.getY(0)).toBeLessThan(p.getY(1));
    expect(p.getY(1) - p.getY(0)).toBeLessThan(0.3);
  });

  it('nezasáhne vějíř přesahující jižní, šikmou nebo boční hranu ani dolní břeh', () => {
    for (const [s, u] of [[-23, 0], [283, 0], [289, 40], [280, 89], [260, 50]]) {
      const g = patch(s, u, 2);
      expect(trial(g).attributes.position.array).toEqual(g.attributes.position.array);
    }
  });

  it('odmítne vadnou síť a chybějící profil', () => {
    const g = patch(-12, 0, 3);
    expect(() => recess(g, stefanikAxis, stefanikPlan, () => null, 1)).toThrow();
    g.index.array.reverse();
    expect(() => trial(g)).toThrow();
    expect(() => trial(new BufferGeometry())).toThrow();
  });
});
