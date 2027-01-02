import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { blocked, walkRoutes, walkWorld } from '../lib/walk-routes';

// Zábrany lávek a schodů nesmějí nic přehradit: chůze a jízda po všech osách desek, schodů a ulic kolem nich
// oběma směry s přesahem za oba konce. Po změně dat: npx vite-node tools/build-walk-rail-openings.ts
it('žádná zábrana lávky nebo schodů nepřehradí cestu', async () => {
  const world = await walkWorld();
  const guards = world.bridges.walkGuards;
  expect(guards.length).toBeGreaterThan(30_000);
  const without = world.collision([]), withGuards = world.collision(guards);
  const stopped = walkRoutes(world, guards).flatMap((r) => blocked(r, without, withGuards) ?? []);
  expect(stopped.map((b) => `${b.route.kind} ${b.route.id} u ${b.x.toFixed(1)}, ${b.z.toFixed(1)}`)).toEqual([]);

  // Sjízdné cesty, po jejichž ose dřív zábradlí lávek a ramp vedlo (1168581368 u nástupu rampy a další).
  // Auto i chodec je projedou oběma směry, po terénu i po výšce, na kterou je cesta vysadí (desky nad ní),
  // a zábradlí je nikam neodsune.
  const ids = new Set([1168581368, 1168581365, 1168581364, 365276483, 303052474, 270463979, 362911046, 362946465, 363073481, 4648416, 95598745,
    1503643187, 364487729, 1081741787, 8662683, 21991663, 472230371, 921985772, 1250375353, 106502250, 139573551, 804696024,
    22907556, 98504465, 41930151, 1125244219, 73227610, 489558303, 913902178]);
  const dir = new URL('../../public/data/world/', import.meta.url), pushed = new Set<string>(), seen = new Set<number>();
  for (const f of readdirSync(dir).filter((f) => f.startsWith('t_'))) {
    const tile = decodeTile(new Uint8Array(readFileSync(new URL(f, dir))).buffer) as { roads: { id: number; p: ArrayLike<number>; bridge?: boolean; tunnel?: boolean }[] };
    for (const r of tile.roads) {
      if (!ids.has(r.id) || r.bridge || r.tunnel) continue;
      seen.add(r.id);
      const p = Array.from(r.p);
      const points = Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
      for (const way of [points, points.slice().reverse()]) {
        let lifted = world.terrain.heightAt(way[0][0], way[0][1]);
        for (let i = 1; i < way.length; i++) {
          const [[ax, az], [bx, bz]] = [way[i - 1], way[i]], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / .2));
          for (let k = 0; k <= n; k++) {
            const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
            lifted = without.groundAt(x, z, lifted + .5).y;
            for (const y of [world.terrain.heightAt(x, z) + .35, lifted + .35]) for (const [radius, height] of [[.9, 1.5], [.3, 1.4]]) {
              const a = without.resolve(x, z, radius, y, height), ax0 = a.x, az0 = a.z;
              const b = withGuards.resolve(x, z, radius, y, height);
              if (Math.hypot(b.x - ax0, b.z - az0) > .01) pushed.add(`${r.id} u ${x.toFixed(0)}, ${z.toFixed(0)}`);
            }
          }
        }
      }
    }
  }
  expect(seen.size).toBe(ids.size);
  expect([...pushed]).toEqual([]);
}, 600_000);
