// 5. května nad Michelskou: desky ve výšce z DMP, pod nimi projede autobus a po nich se dá jet bez schodů.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { Collision } from '../../src/world/Collision';
import { Polyline } from '../../src/core/util';
import { builtSolidParapets } from '../lib/solid-parapets';

const tile = (name: string) => decodeTile(new Uint8Array(readFileSync(new URL('../../public/data/world/' + name, import.meta.url))).buffer);
const DECKS = [24610906, 24610908];
const roads = ['t_5_9.bin', 't_6_9.bin', 't_5_10.bin', 't_6_10.bin'].flatMap((name) => { try { return tile(name).roads; } catch { return []; } });
const along = (p: ArrayLike<number>, step = .25) => {
  const out: [number, number, number, number][] = [];
  for (let i = 2; i < p.length; i += 2) {
    const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], length = Math.hypot(dx, dz);
    for (let s = 0; s < length; s += step) out.push([p[i - 2] + dx * s / length, p[i - 1] + dz * s / length, -dz / length, dx / length]);
  }
  return out;
};
const ROUTES = {
  // Obě trasy pokračují za konce nových desek na ulici i na sousední desky, ať schod na konci neunikne.
  vychod: [2725.4, 4797.1, 2798.9, 4847.8, 2871.4, 4896.8, 2905.2, 4919.4, 3008.2, 4987.3, 3077.9, 5032, 3094, 5042.5, 3110.2, 5052.5, 3132.6, 5066.5, 3152.5, 5079.7, 3183.8, 5106.4],
  zapad: [3200.9, 5094.8, 3146, 5059.5, 3144.7, 5058.7, 3137.9, 5054.4, 3118.2, 5042, 3090.6, 5024.2, 3015.7, 4976, 2907.5, 4905, 2878.2, 4885.6, 2805.8, 4836.7, 2736.7, 4788.9],
};

describe('5. května nad Michelskou', () => {
  let world: Awaited<ReturnType<typeof builtSolidParapets>>;
  beforeAll(async () => { world = await builtSolidParapets(); }, 120_000);

  it('pod deskami zbývá na silnicích aspoň 4,8 m', () => {
    let clearance = Infinity;
    const checked = new Set<number>();
    for (const road of roads.filter((r) => !r.bridge && ['primary', 'secondary', 'tertiary', 'residential'].includes(r.t))) for (const [x, z] of along(road.p, 1)) for (const id of DECKS) {
      const deck = world.bridges.deckAt(x, z, undefined, id);
      if (deck === null || x < 2905 || x > 3060) continue;
      checked.add(id);
      clearance = Math.min(clearance, deck - 1.4 - world.terrain.heightAt(x, z));
    }
    expect(checked.size).toBe(2);
    expect(clearance).toBeGreaterThan(4.8);
  });

  it('po obou vozovkách se jede bez schodů', () => {
    const collision = new Collision(world.terrain, world.bridges, [], [], []);
    const steps: string[] = [];
    for (const [name, route] of Object.entries(ROUTES)) for (const side of [-4, 0, 4]) {
      const path: [number, number][] = [];
      for (const [px, pz, nx, nz] of along(route)) {
        const x = px + nx * side, z = pz + nz * side, last = path.at(-1);
        const count = last ? Math.max(1, Math.ceil(Math.hypot(x - last[0], z - last[1]) / .25)) : 1;
        for (let k = 1; k < count; k++) path.push([last![0] + (x - last![0]) * k / count, last![1] + (z - last![1]) * k / count]);
        path.push([x, z]);
      }
      let y: number | undefined;
      for (const [x, z] of path) {
        const next = collision.groundAt(x, z, y === undefined ? Infinity : y + .5).y;
        if (y !== undefined && Math.abs(next - y) > .05) steps.push(`${name} ${side} u ${x.toFixed(1)}, ${z.toFixed(1)}: ${y.toFixed(2)}>${next.toFixed(2)} t ${world.terrain.heightAt(x, z).toFixed(2)}`);
        y = next;
      }
    }
    expect(steps).toEqual([]);
  });

  // Pokles k nižšímu východnímu uzlu: nejvýš 6 % a lomy zaoblené (sklon se po 8 m mění nejvýš o 2,5 %).
  it('pokles na východ má sklon nejvýš 6 % a zaoblené lomy', () => {
    const collision = new Collision(world.terrain, world.bridges, [], [], []);
    for (const route of Object.values(ROUTES)) {
      const line = new Polyline(route), slopes: number[] = [];
      let y: number | undefined, last: number | undefined;
      for (let s = 0; s <= line.length; s += 8) {
        const [x, z] = line.sample(s);
        if (x < 3000 || x > 3150) { last = undefined; y = undefined; continue; }
        const next = collision.groundAt(x, z, y === undefined ? Infinity : y + .8).y;
        if (y !== undefined) {
          const slope = (next - y) / 8;
          expect(Math.abs(slope), `sklon u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeLessThanOrEqual(.06);
          if (last !== undefined) expect(Math.abs(slope - last), `lom u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeLessThan(.025);
          last = slope; slopes.push(slope);
        }
        y = next;
      }
      expect(slopes.length).toBeGreaterThan(10);
    }
  });
});
