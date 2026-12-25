import { expect, it } from 'vitest';
import type { BufferGeometry } from 'three';
import { job } from './crash.job';
import { crashedCar, crashedGlass } from './crashCar';

const tris = (g: BufferGeometry) => g.attributes.position.count / 3;

it('postup drží pořadí metodického listu a skutečnou délku práce', () => {
  expect(job.steps.map(s => s.label)).toEqual(['tech.stabilise', 'tech.battery', 'tech.glass', 'tech.door', 'tech.extricate', 'tech.sweep']);
  expect(job.steps.every(s => s.seconds >= 120 && !s.runs)).toBe(true);
  expect(job.blocksRoad).toBe(true);
});

it('každý krok je jedna konečná geometrie v rozpočtu', () => {
  job.steps.forEach((_, i) => {
    const g = job.geometry(i, 8);
    g.computeBoundingBox();
    expect(g.groups).toHaveLength(0);
    expect(tris(g)).toBeLessThan(3000);
    expect([...g.attributes.position.array].every(Number.isFinite)).toBe(true);
    expect(g.boundingBox!.min.y).toBeGreaterThan(-0.05);
  });
  expect(tris(crashedGlass())).toBeLessThan(40);
});

/** Zasáhne vodorovný paprsek z levé strany (+x) plech ve výšce y a místě z? */
const hit = (open: boolean, y: number, z: number) => {
  const p = crashedCar(open).attributes.position;
  for (let i = 0; i < p.count; i += 3) {
    if (Math.min(p.getX(i), p.getX(i + 1), p.getX(i + 2)) < 0.6) continue;
    const s = [0, 1, 2].map(k => {
      const a = i + k, b = i + (k + 1) % 3;
      return (p.getZ(b) - p.getZ(a)) * (y - p.getY(a)) - (p.getY(b) - p.getY(a)) * (z - p.getZ(a));
    });
    if (s.every(v => v > 1e-9) || s.every(v => v < -1e-9)) return true;
  }
  return false;
};

it('okna jsou otvory a sloupek za zadními dveřmi zůstává', () => {
  expect([hit(false, 1.2, -0.6), hit(false, 1.2, 0.2), hit(false, 1.2, -1.06)]).toEqual([false, false, true]);
});

it('odstraněné dveře leží vedle vozu a v boku zůstane otvor', () => {
  expect([hit(false, 0.7, 0.31), hit(true, 0.7, 0.31)]).toEqual([true, false]);
  // Zadní dveře zůstávají zavřené.
  expect(hit(true, 0.7, -0.61)).toBe(true);
  const open = crashedCar(true), closed = crashedCar(false);
  open.computeBoundingBox(); closed.computeBoundingBox();
  expect(open.boundingBox!.max.x).toBeGreaterThan(2);
  expect(closed.boundingBox!.max.x).toBeLessThan(1.2);
  // Příď je proti neporušenému vozu (2,35 m) zmáčknutá.
  expect(closed.boundingBox!.max.z).toBeLessThan(2.2);
});
