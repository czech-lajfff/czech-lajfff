import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createBirdModel, type BirdDetail, type BirdModel, type BirdPose } from '../../src/birds/model';
import { BIRDS } from '../../src/birds/species';

const glide: BirdPose = { phase: 0, flap: 0, fold: 0, tail: 0.2, legs: 0 };
/** obálka vrcholů v dané póze (po kostře) */
function bounds(m: BirdModel, pose: BirdPose): THREE.Box3 {
  m.pose(pose);
  m.group.updateMatrixWorld(true);
  m.mesh.skeleton.update();
  const box = new THREE.Box3(), v = new THREE.Vector3(), n = m.mesh.geometry.getAttribute('position').count;
  for (let i = 0; i < n; i++) box.expandByPoint(m.mesh.getVertexPosition(i, v));
  return box;
}
const triangles = (m: BirdModel) => m.mesh.geometry.getAttribute('position').count / 3;

describe.each(Object.values(BIRDS))('model: $id', (s) => {
  it('má rozpětí a délku druhu a složená křídla u těla', () => {
    const m = createBirdModel(s.id, 3), open = bounds(m, glide), folded = bounds(m, { ...glide, fold: 1 });
    const width = open.max.x - open.min.x, length = open.max.z - open.min.z;
    expect(width).toBeGreaterThan(s.span * 0.95);
    expect(width).toBeLessThan(s.span * 1.03);
    expect(length).toBeGreaterThan(s.length * 0.8);
    expect(length).toBeLessThan(s.length * 1.3);
    expect(folded.max.x - folded.min.x).toBeLessThan(s.span * 0.3);
    expect(open.min.x + open.max.x).toBeCloseTo(0, 3);
  });

  it('sokol a poštolka sedí vzpřímeně chodidly na podložce, rorýs pózu vsedě nemá', () => {
    const m = createBirdModel(s.id, 3), sat = bounds(m, { ...glide, sit: 1, legs: 1, tail: 0 });
    if (s.id === 'swift') {
      const flying = bounds(m, { ...glide, legs: 1, tail: 0 });
      expect(sat.max.y - sat.min.y).toBeCloseTo(flying.max.y - flying.min.y);
      return;
    }
    expect(sat.max.x - sat.min.x).toBeLessThan(s.span * 0.3);
    expect(sat.max.y - sat.min.y).toBeGreaterThan(s.length * 0.45);
    // ocas a letky mohou přesahovat jen málo pod chodidla
    expect(sat.min.y).toBeGreaterThan(-m.stand - s.length * 0.15);
    expect(sat.min.y).toBeLessThan(-m.stand + s.length * 0.03);
  });

  it('mávne nahoru i dolů a nohy vysune jen na dosednutí', () => {
    const m = createBirdModel(s.id, 1);
    expect(bounds(m, { ...glide, flap: 1, phase: Math.PI / 2 }).max.y).toBeGreaterThan(s.span * 0.2);
    expect(bounds(m, { ...glide, flap: 1, phase: -Math.PI / 2 }).min.y).toBeLessThan(-s.span * 0.2);
    expect(bounds(m, { ...glide, legs: 1 }).min.y).toBeLessThan(bounds(m, glide).min.y - s.length * 0.04);
  });

  it('úrovně přidávají trojúhelníky a i Ultra je jeden lehký objekt', () => {
    const count = ([0, 1, 2, 3] as BirdDetail[]).map((d) => triangles(createBirdModel(s.id, d)));
    for (let i = 1; i < 4; i++) expect(count[i]).toBeGreaterThan(count[i - 1]);
    expect(count[0]).toBeLessThan(700);
    expect(count[3]).toBeLessThan(12000);
  });
});
