import { InstancedMesh, Matrix4, Object3D, SphereGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { dogSpots, shadeBirds, shadeDogs, type AnimalSpot } from '../../src/city/animalShade';
import { DogBatch } from '../../src/city/dogBatch';
import { dogCoat } from '../../src/city/dogCoats';
import { DogPose } from '../../src/city/dogPose';
import { DOG_BONES, dogForm } from '../../src/city/dogRig';
import { dogProfile, type Dog } from '../../src/city/dogLogic';
import type { ContactShade } from '../../src/vehicles/contactShade';

const m = new Matrix4();
const dogs = () => { const all: Dog[] = []; for (let i = 1; i < 400; i++) { const d = dogProfile(i, 1); if (d) all.push(d); } return all; };
const pose = new DogPose(), PAWS = ['flPaw', 'frPaw', 'hlPaw', 'hrPaw'].map((n) => DOG_BONES.indexOf(n as (typeof DOG_BONES)[number]) * 3);
function spots(d: Dog, h: number, sit = 0): AnimalSpot[] {
  const b = new DogBatch(), out: AnimalSpot[] = []; b.begin(); b.ball(0, 0, 0); // cizí díl v dávce se nepočítá
  d.x = 10; d.z = -20; d.h = h; const from = b.mesh.count; const form = dogForm(d.shape); d.motion.sit = sit; pose.solve(form, d.motion);
  b.animal(10, 2, -20, h, form, pose, dogCoat(d.shape, d.coat), d.shape, false);
  dogSpots(b.mesh, from, m, 10, 2, -20, h, out); return out;
}
/** zapsané skvrny místo tabulek */
const record = () => { const list: number[][] = []; return { list, shade: { addFeet: (...a: number[]) => { if (a[4] > 0) list.push(a); } } as unknown as ContactShade }; };

describe('skvrny pod zvířaty', () => {
  it('pes má skvrnu pod předními a zadními tlapkami ve svém směru a velikost podle modelu', () => {
    const all = dogs(), shapes = [...new Set(all.map((d) => d.shape))], radius: number[] = [];
    expect(shapes.length).toBeGreaterThan(2);
    for (const shape of shapes) for (const h of [0, 1.1, -2.4]) {
      const [front, back, ...rest] = spots(all.find((d) => d.shape === shape)!, h);
      expect(rest).toEqual([]); expect(front.y).toBe(2);
      const dx = front.x - back.x, dz = front.z - back.z, gap = Math.hypot(dx, dz);
      expect(Math.sin(h) * dx + Math.cos(h) * dz).toBeCloseTo(gap, 4); expect(gap).toBeGreaterThan(0.1);
      // každá tlapka stojí ve své skvrně, ne na jejím okraji
      PAWS.forEach((k, i) => { const x = 10 + Math.cos(h) * pose.at[k] + Math.sin(h) * pose.at[k + 2], z = -20 - Math.sin(h) * pose.at[k] + Math.cos(h) * pose.at[k + 2], s = i < 2 ? front : back; expect(Math.hypot(x - s.x, z - s.z)).toBeLessThan(s.radius * 0.7); });
      expect((front.x + back.x) / 2).toBeCloseTo(10, 0); expect((front.z + back.z) / 2).toBeCloseTo(-20, 0);
      expect(front.radius).toBeGreaterThan(gap / 2); // skvrny se slijí
      expect(front.radius).toBeLessThan(0.37); if (h === 0) radius.push(front.radius);
    }
    expect(Math.max(...radius)).toBeGreaterThan(Math.min(...radius) * 1.3);
  });
  it('sedící pes s ocasem na zemi nemá skvrnu širší než velký stojící a skvrny se pořád slijí', () => {
    const all = dogs();
    for (const shape of new Set(all.map((d) => d.shape))) {
      const [front, back] = spots(all.find((d) => d.shape === shape)!, 0, 1);
      expect(front.radius).toBeLessThan(0.37); expect(front.z - back.z).toBeLessThan(2 * front.radius);
    }
  });
  it('s dálkou slábne a za dosahem není', () => {
    const { list, shade } = record(), at = (x: number) => ({ x, y: 0, z: 0, radius: 0.3 });
    shadeDogs(shade, [at(2), at(17), at(30)], { x: 0, y: 0, z: 0 });
    expect(list).toHaveLength(2); expect(list[1][4]).toBeLessThan(list[0][4]);
  });
  it('pták ji má jen na zemi, ve vzduchu ne, a menší pták menší', () => {
    const mesh = new InstancedMesh(new SphereGeometry(), undefined, 3), o = new Object3D(), { list, shade } = record();
    [1, 0.4, 1].forEach((k, i) => { o.position.set(i, 0, 1); o.scale.setScalar(k); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
    shadeBirds(shade, mesh, (i) => (i === 2 ? 0.3 : 0), 0.15, m, { x: 0, y: 1, z: 0 });
    expect(list.map((a) => a[0])).toEqual([0, 1]); expect(list[1][3]).toBeLessThan(list[0][3]);
    mesh.visible = false; list.length = 0; shadeBirds(shade, mesh, () => 0, 0.15, m, { x: 0, y: 1, z: 0 }); expect(list).toEqual([]);
  });
});
