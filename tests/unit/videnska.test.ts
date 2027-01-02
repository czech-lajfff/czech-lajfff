// Vídeňská u depa Kačerov: tři železniční koleje nad silnicí (highDecks.ts). Desky stojí ve výšce podle DMP, pod nimi
// projede autobus a koleje na násep navazují bez schodu.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { trainTrack } from '../../src/transit/railPaths';
import { Collision } from '../../src/world/Collision';
import { railStrips } from '../lib/rail-strips';
import { builtSolidParapets } from '../lib/solid-parapets';

const DECKS = [180416584, 38089413, 4844971];
const SLAB = .45;
const { roads } = decodeTile(new Uint8Array(readFileSync(new URL('../../public/data/world/t_4_11.bin', import.meta.url))).buffer);

/** body po půl metru podél cesty */
const along = (p: ArrayLike<number>) => {
  const out: [number, number][] = [];
  for (let i = 2; i < p.length; i += 2) {
    const length = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    for (let s = 0; s < length; s += .5) out.push([p[i - 2] + (p[i] - p[i - 2]) * s / length, p[i - 1] + (p[i + 1] - p[i - 1]) * s / length]);
  }
  return out;
};

describe('Vídeňská pod železnicí', () => {
  let world: Awaited<ReturnType<typeof builtSolidParapets>>;
  beforeAll(async () => { world = await builtSolidParapets(); }, 120_000);

  it('pod všemi deskami zbývá na silnici aspoň 4,8 m', () => {
    let clearance = Infinity;
    const checked = new Set<number>();
    for (const road of roads.filter((r) => r.t === 'secondary')) for (const [x, z] of along(road.p)) for (const id of DECKS) {
      const deck = world.bridges.deckAt(x, z, undefined, id);
      if (deck === null || Math.hypot(x - 2485, z - 5775) > 40) continue;
      checked.add(id);
      clearance = Math.min(clearance, deck - SLAB - world.terrain.heightAt(x, z));
    }
    expect(checked.size).toBe(3);
    expect(clearance).toBeGreaterThan(4.8);
  });

  it('opěry nezavírají silnice ani pěšiny', () => {
    const collision = new Collision(world.terrain, world.bridges, [], [], []);
    const blocked: string[] = [];
    for (const way of roads) for (const [x, z] of along(way.p)) {
      if (x < 2300 || x > 2700 || z < 5640 || z > 5830) continue;
      if (collision.resolve(x, z, .3, world.terrain.heightAt(x, z) + .1, 1.6).hit) blocked.push(`${way.id} ${way.t} u ${x.toFixed(0)}, ${z.toFixed(0)}`);
    }
    expect(blocked).toEqual([]);
  });

  it('vlaky jedou přes mosty po deskách, ne po silnici pod nimi', () => {
    const rail = JSON.parse(readFileSync('public/data/transit.json', 'utf8')).routes.filter((r: any) => r.mode === 'rail');
    let checked = 0;
    for (const route of rail) for (const v of route.variants) for (const [x, z] of along(trainTrack(route, v).p)) {
      if (x < 2470 || x > 2505 || z < 5750 || z > 5790) continue;
      checked++;
      expect(DECKS.some((id) => world.bridges.deckAt(x, z, undefined, id) !== null), `${route.short}/${v.dir} u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBe(true);
    }
    expect(checked).toBeGreaterThan(160);
  });

  it('po celé délce kolejí u mostů terén nepřekrývá štěrk ani kolejnici', () => {
    const { terrain } = world;
    const { stripAt, samples } = railStrips(world);
    let covered = -Infinity, checked = 0, worstAt = '';
    for (const [x, z] of samples()) {
      if (x < 2200 || x > 2750 || z < 5580 || z > 5860) continue;
      checked++;
      const over = terrain.drawnHeightAt(x, z) - stripAt(x, z);
      if (over > covered) { covered = over; worstAt = `${x.toFixed(1)}, ${z.toFixed(1)}`; }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(covered, worstAt).toBeLessThan(.015);
  }, 90_000);

});
