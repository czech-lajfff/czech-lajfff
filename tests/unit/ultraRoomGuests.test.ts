import { preparedTest } from '../lib/preparedTest';
import { Matrix4 } from 'three';
import { describe, expect, it } from 'vitest';
import { UltraBuilder } from '../../src/city/ultra/ultraBuilder';
import { InteriorCrowd } from '../../src/interiors/InteriorCrowd';
import { roomPlan } from '../../src/interiors/roomPlan';
import type { Guest } from '../../src/interiors/ultra/roomFurniture';
import { PICTURE_KINDS, picture } from '../../src/interiors/ultra/roomShell';
import { buildRoom } from '../../src/interiors/ultra/ultraRoom';
import * as THREE from 'three';

/** sedadla u stolů stejně jako v Interiors.ts */
const seats = (tables: readonly { x: number; z: number }[]) => tables.flatMap(({ x, z }) => [-0.5, 0.5].flatMap((dx) => [-1, 1].map((s) => ({ x: x + dx, z: z + s * 0.86, table: { x, z } }))));

describe('hosté v místnostech Ultra', () => {
  for (const type of ['pub', 'restaurant'] as const) preparedTest(`${type}: dítě má limonádu a u jeho stolu pijí alkohol jen dospělí na svém místě`, 4, function* () {
    let children = 0, alcohol = 0;
    for (const seed of [1, 7, 216, 977, 4242]) {
      if (seed !== 1) yield;
      const { W, D, tables } = roomPlan(type, seed), all = seats(tables);
      const guests: Guest[] = all.filter((_, i) => (i * 7 + seed) % 4 !== 0).map(({ x, z }, i) => ({ x, z, child: (i + seed) % 3 === 0 }));
      const { drinks } = buildRoom(type, { W, D, H: 3.6, seed, tables, guests });
      for (const s of all) {
        const g = guests.find((q) => q.x === s.x && q.z === s.z), family = guests.some((q) => q.child && Math.abs(q.x - s.table.x) < 1 && Math.abs(q.z - s.table.z) < 1);
        const near = drinks.filter((d) => Math.hypot(d.x - s.x, d.z - s.z) < 0.8 && Math.sign(d.z - s.table.z) === Math.sign(s.z - s.table.z) && Math.sign(d.x - s.table.x) === Math.sign(s.x - s.table.x));
        if (g?.child) { children++; expect(near.length).toBe(1); expect(near[0].alcohol).toBe(false); }
        else if (!g && family) expect(near).toEqual([]);
        alcohol += near.filter((d) => d.alcohol).length;
      }
    }
    expect(children).toBeGreaterThan(10);
    expect(alcohol).toBeGreaterThan(10);
  });

  it('bez dětí zůstanou stoly prostřené jako dosud', () => {
    const { W, D, tables } = roomPlan('pub', 216);
    expect(buildRoom('pub', { W, D, H: 3.6, seed: 216, tables }).drinks.filter((d) => d.alcohol).length).toBeGreaterThan(tables.length);
  });

  it('obsazení místnosti hlásí děti podle skutečné postavy', () => {
    const crowd = new InteriorCrowd(null, null, () => ({ temp: 21, rain: 0 }) as never);
    const list = seats(roomPlan('pub', 216).tables).map(({ x, z }) => ({ x, z, heading: 0, top: 0.46 }));
    let children = 0, people = 0;
    for (let seed = 1; seed < 12; seed++) for (const g of crowd.populate(new THREE.Scene(), { kind: 'pub', staff: [], seats: list, stands: [], routes: [] }, 20, seed)) { people++; children += Number(g.child); expect(list.some((s) => s.x === g.x && s.z === g.z)).toBe(true); }
    expect(people).toBeGreaterThan(40);
    expect(children).toBeGreaterThan(0);
    expect(children).toBeLessThan(people / 2);
  });

  for (const type of ['shop', 'pharmacy'] as const) it(`${type}: pokladna nezakrývá obličej prodavače`, () => {
    const { W, D, tables } = roomPlan(type, 216), { solid } = buildRoom(type, { W, D, H: 3.6, seed: 216, tables });
    // prodavač stojí na x = 0,9; monitory a stojánky nad pultem mu musí nechat volný výhled
    for (let i = 0; i < solid.pos.length; i += 3) {
      const [x, y, z] = solid.pos.slice(i, i + 3);
      if (y > 1.34 && y < 1.95 && z > -D / 2 + 1.05 && z < -D / 2 + 2 && Math.abs(x - 0.9) < 0.35) throw new Error(`zakrývá: ${x} ${y} ${z}`);
    }
  });

  it('obrazy v místnosti se střídají a nepřesahují rám', () => {
    const kinds = new Set<number>();
    for (let seed = 1; seed < 9; seed++) {
      const b = new UltraBuilder(seed), row: number[] = [];
      for (let i = 0; i < PICTURE_KINDS; i++) {
        const from = b.pos.length, [w, h] = i % 2 ? [0.62, 0.72] : [1.2, 0.72];
        row.push(picture(b, new Matrix4(), w, h, { color: '#a98242' }));
        for (let k = from; k < b.pos.length; k += 3) if (Math.abs(b.pos[k]) > w / 2 + 0.06 || Math.abs(b.pos[k + 1]) > h / 2 + 0.06 || b.pos[k + 2] > 0.036) throw new Error(`motiv ${row.at(-1)}: ${b.pos.slice(k, k + 3)}`);
      }
      expect(new Set(row).size).toBe(PICTURE_KINDS);
      kinds.add(row[0]);
    }
    expect(kinds.size).toBeGreaterThan(2);
  });
});
