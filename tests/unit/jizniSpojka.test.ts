// Jižní spojka nad Vídeňskou: desky v úrovni DMP, pod nimi projede autobus, po nich se dá jet bez schodů.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { Collision } from '../../src/world/Collision';
import { builtSolidParapets } from '../lib/solid-parapets';

const tile = (name: string) => decodeTile(new Uint8Array(readFileSync(new URL('../../public/data/world/' + name, import.meta.url))).buffer);
const roads = ['t_4_10.bin', 't_4_11.bin', 't_5_10.bin', 't_5_11.bin', 't_6_10.bin', 't_6_11.bin'].flatMap((name) => { try { return tile(name).roads; } catch { return []; } });
const DECKS = [1240416819, 915414927, 915414925, 1240416821, 985447026, 1162221036, 1162221035, 25923937, 25923942];
const SLABS = [1.4, 1.4, 1.4, 1.4, .5, 1.4, 1.4, 1.4, 1.4];
const along = (p: ArrayLike<number>, step = .25) => {
  const out: [number, number, number, number][] = [];
  for (let i = 2; i < p.length; i += 2) {
    const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], length = Math.hypot(dx, dz);
    for (let s = 0; s < length; s += step) out.push([p[i - 2] + dx * s / length, p[i - 1] + dz * s / length, -dz / length, dx / length]);
  }
  return out;
};
const ROUTES = {
  jizni: [2490, 5520.1, 2510.5, 5521.7, 2530.9, 5523.8, 2551.3, 5526.3, 2595.3, 5532.7, 2620.4, 5536.8, 2706.9, 5550.7, 2734, 5555, 2761, 5558, 2816, 5562, 2870, 5563, 2898, 5562, 2920.5, 5561.3, 2965.6, 5556.7],
  severni: [2965.2, 5541.6, 2931.3, 5545.3, 2897, 5547, 2845, 5548, 2792, 5546, 2740, 5541, 2714.1, 5536.7, 2630.5, 5523.4, 2561.7, 5512.4, 2541.8, 5509.7, 2521.7, 5507.5, 2501.6, 5505.8],
  odbocka: [2551.3, 5526.3, 2595.3, 5532.7, 2616.6, 5541.8, 2626.5, 5546.1, 2635.7, 5553.7],
  rampa: [2661.9, 5577.2, 2670.5, 5567.2, 2681.4, 5561, 2695.4, 5557.9, 2706, 5557, 2734, 5555],
};

describe('Jižní spojka nad Vídeňskou', () => {
  let world: Awaited<ReturnType<typeof builtSolidParapets>>;
  let collision: Collision;
  beforeAll(async () => {
    world = await builtSolidParapets();
    collision = new Collision(world.terrain, world.bridges, [], [], []);
  }, 120_000);

  it('pod deskami zbývá na silnici aspoň 4,8 m', () => {
    let clearance = Infinity;
    const checked = new Set<number>();
    for (const road of roads.filter((r) => !r.bridge && (r.t === 'secondary' || r.t === 'tertiary'))) for (const [x, z] of along(road.p, 1)) DECKS.forEach((id, i) => {
      if (x < 2560 || x > 2610) return;
      const deck = world.bridges.deckAt(x, z, undefined, id);
      if (deck === null) return;
      checked.add(id);
      clearance = Math.min(clearance, deck - SLABS[i] - world.terrain.heightAt(x, z));
    });
    expect(checked.size).toBeGreaterThanOrEqual(4);
    expect(clearance).toBeGreaterThan(4.8);
  });

  it('po obou vozovkách i odbočce se jede bez schodů', () => {
    const steps: string[] = [];
    for (const [name, route] of Object.entries(ROUTES)) for (const side of [-3, 0, 3]) {
      let y: number | undefined;
      // v lomu trasy odskočí boční bod i o metr, mezeru proto projet po krocích
      const path: [number, number][] = [];
      for (const [px, pz, nx, nz] of along(route)) {
        const x = px + nx * side, z = pz + nz * side, last = path.at(-1);
        const count = last ? Math.max(1, Math.ceil(Math.hypot(x - last[0], z - last[1]) / .25)) : 1;
        for (let k = 1; k < count; k++) path.push([last![0] + (x - last![0]) * k / count, last![1] + (z - last![1]) * k / count]);
        path.push([x, z]);
      }
      for (const [x, z] of path) {
        const next = collision.groundAt(x, z, y === undefined ? Infinity : y + .5).y;
        if (y !== undefined && Math.abs(next - y) > .065) steps.push(`${name} ${side} u ${x.toFixed(2)}, ${z.toFixed(2)}: ${(next - y).toFixed(2)} ${y.toFixed(2)}>${next.toFixed(2)} t ${world.terrain.heightAt(x, z).toFixed(2)}`);
        y = next;
      }
    }
    expect(steps).toEqual([]);
  });

  it('opěry nezavírají silnice ani pěšiny pod mosty', () => {
    const blocked: string[] = [];
    // silnice navazující na desky vedou po nájezdu, ne po zemi pod ním
    for (const way of roads.filter((r) => !r.bridge && ![217998454, 915414929, 25923939, 1240416817, 1240416818, 1240416820, 4844948, 1327917967, 296402378, 25923940].includes(r.id))) for (const [x, z] of along(way.p, .5)) {
      if (x < 2560 || x > 2610 || z < 5490 || z > 5570) continue;
      if (collision.resolve(x, z, .3, world.terrain.heightAt(x, z) + .1, 1.6).hit) blocked.push(`${way.id} ${way.t} u ${x.toFixed(0)}, ${z.toFixed(0)}`);
    }
    expect(blocked).toEqual([]);
  });
});
