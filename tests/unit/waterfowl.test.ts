import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import river from '../../public/data/river.json';
import { avoidHull, weirLength, gullSize, Waterfowl } from '../../src/city/waterfowl';
import type { FaunaActivity } from '../../src/city/faunaCalendar';
import type { GameCtx } from '../../src/core/ctx';
describe('Úhyb vodních ptáků', () => {
  const boat = { x: 2, z: -7 };
  it('neposune vzdáleného ptáka a blízkého vytlačí od středu trupu', () => {
    const far = { x: 2, z: 8 }, near = { x: 5, z: -7 };
    avoidHull(far, boat, 0, -1); avoidHull(near, boat, 0, -1);
    expect(far).toEqual({ x: 2, z: 8 }); expect(near).toEqual({ x: 11, z: -7 });
  });
  it('při shodě středů zamíří napříč proudem', () => {
    const p = { ...boat }; avoidHull(p, boat, 0, -1);
    expect(p).toEqual({ x: -7, z: -7 });
  });
});
describe('Kormoráni na jezech', () => {
  it('vynechají jen krátký jez Čertovky v úzkém korytě', () => {
    const names = [...new Set(river.cuts.filter((c) => c.kind === 'weir').map((c) => c.name))];
    expect(names.length).toBeGreaterThan(4);
    expect(names.filter((n) => weirLength(river.cuts, n) < 45)).toEqual(['Čertovka (jez u Velkopřevorského mlýna)']);
  });
});

it('letící racek ve dne v dálce celý; u kamery a za soumraku se zmenšuje', () => {
  expect(gullSize(3, 4, 30 ** 2)).toBe(1);
  expect(gullSize(0, 3, 8 ** 2)).toBe(0);
  expect(gullSize(0, 3, 10 ** 2)).toBe(0.5);
  expect(gullSize(2, 2.25, 30 ** 2)).toBe(0.25);
  expect(gullSize(0, 0, 30 ** 2)).toBe(0);
});

describe('Plynulý počet letících racků', () => {
  const dt = 1 / 30;
  function world() {
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(-652, 20, 112); // 60 m od kroužícího hejna u Karlova mostu, ostatní stanoviště daleko
    const ctx = {
      camera, scene: new THREE.Scene(), time: { date: new Date(2026, 0, 15, 12) },
      collision: { bridges: { walls: [] } },
      terrain: { water: { cuts: [] }, isWater: () => false, waterLevelAt: () => 0, heightAt: () => 0 },
    } as unknown as GameCtx;
    const birds = new Waterfowl(ctx, () => []);
    const activity = (gull: number, gullFlight = 1) =>
      ({ swan: 0, mallard: 0, coot: 0, cormorant: 0, gull, gullFlight, corvidFlying: 0 }) as FaunaActivity;
    const matrix = new THREE.Matrix4(), scale = new THREE.Vector3();
    /** velikosti racků po jednom snímku, čtyři místa (chybějící = 0) */
    const step = (a: FaunaActivity, inside = false) => {
      birds.update(dt, a, inside);
      return [0, 1, 2, 3].map(i => {
        if (i >= birds.wings.count) return 0;
        birds.wings.getMatrixAt(i, matrix);
        return scale.setFromMatrixScale(matrix).x;
      });
    };
    return { camera, activity, step };
  }

  for (const [from, to] of [[2, 1], [4, 3]]) it(`změna cíle ${from} → ${to} nezmění žádného ptáka skokem`, () => {
    const { activity, step } = world();
    let sizes = step(activity(from / 4));
    expect(sizes.filter(v => v > .999).length).toBe(from);
    for (let f = 0; f < 150; f++) {
      const next = step(activity(to / 4));
      next.forEach((v, i) => expect(Math.abs(v - sizes[i])).toBeLessThanOrEqual(.5 * dt + 1e-5));
      sizes = next;
    }
    expect(sizes.filter(v => v > .999).length).toBe(to);
    expect(sizes.filter(v => v > 0).length).toBe(to);
  });

  it('po návratu z interiéru i do dosahu je počet rovnou na cíli, po setmění nula', () => {
    const { camera, activity, step } = world();
    step(activity(1));
    step(activity(.25), true);
    for (let f = 0; f < 40; f++) step(activity(.25), true);
    expect(step(activity(.25)).filter(v => v > 0).length).toBe(1);
    camera.position.x = 500;
    for (let f = 0; f < 40; f++) step(activity(.75, 0));
    camera.position.x = -652;
    expect(step(activity(.75, 0))).toEqual([0, 0, 0, 0]);
  });
});
