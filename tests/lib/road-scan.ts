// Projede osy všech sjízdných cest proti zábranám: kde zábrana cestu odsune, tam auto neprojede.
// Výška se drží po zemi i tak, jak cestu vede hra (groundAt od předchozí výšky, tedy i na desku nad ní).
import { readFileSync, readdirSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import type { Collision, Seg } from '../../src/world/Collision';
import type { walkWorld } from './walk-routes';

const FOOT = /^(footway|path|steps|pedestrian|cycleway|platform|bridleway|corridor|track)$/;
const CELL = 4, RADIUS = .9, STEP = .2;
/** Kolik metrů před zábranou se začíná sledovat výška (nájezd na desku musí být v záběru). */
const LEAD = 60;

/**
 * `known` se ptá u každého zásahu zvlášť, dřív než se zásahy sloučí, aby známé místo neschovalo nové vedle sebe.
 * `above` je výška průjezdu nad terénem: výjimka pro desku nesmí schovat zastavení po zemi pod ní.
 */
export function blockedRoads(world: Awaited<ReturnType<typeof walkWorld>>, guards: readonly Seg[], without: Collision, withGuards: Collision,
  known: (id: number, x: number, z: number, above: number) => boolean = () => false) {
  const near = new Set<number>(), key = (i: number, j: number) => i * 100_000 + j;
  for (const g of guards) {
    const n = Math.max(1, Math.ceil(Math.hypot(g.bx - g.ax, g.bz - g.az)));
    for (let k = 0; k <= n; k++) {
      const x = g.ax + (g.bx - g.ax) * k / n, z = g.az + (g.bz - g.az) * k / n;
      for (let i = Math.floor((x - RADIUS - .5) / CELL); i <= Math.floor((x + RADIUS + .5) / CELL); i++)
        for (let j = Math.floor((z - RADIUS - .5) / CELL); j <= Math.floor((z + RADIUS + .5) / CELL); j++) near.add(key(i, j));
    }
  }
  const found = new Map<string, { id: number; x: number; z: number; y: number }>();
  const dir = new URL('../../public/data/world/', import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.startsWith('t_'))) {
    const tile = decodeTile(new Uint8Array(readFileSync(new URL(f, dir))).buffer) as { roads: { id: number; t: string; p: ArrayLike<number>; bridge?: boolean; tunnel?: boolean }[] };
    for (const r of tile.roads) {
      if (r.tunnel || r.bridge || FOOT.test(r.t)) continue;
      const xs: number[] = [], zs: number[] = [], hit: boolean[] = [];
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 2], bz = r.p[i + 3], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / STEP));
        for (let k = 0; k <= n; k++) {
          const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
          xs.push(x); zs.push(z); hit.push(near.has(key(Math.floor(x / CELL), Math.floor(z / CELL))));
        }
      }
      if (!hit.includes(true)) continue;
      const lead = Math.ceil(LEAD / STEP);
      for (const way of [1, -1]) {
        const at = (k: number) => way > 0 ? k : xs.length - 1 - k;
        let h: number | undefined, until = -1;
        for (let k = 0; k < xs.length; k++) {
          // úsek před zábranou i na ní; jinde se nic nepočítá a výška začne znovu od terénu
          if (k > until) for (let j = Math.min(xs.length - 1, k + lead); j >= k; j--) if (hit[at(j)]) { until = j; break; }
          if (k > until) { h = undefined; continue; }
          const x = xs[at(k)], z = zs[at(k)], ground = world.terrain.heightAt(x, z);
          h = without.groundAt(x, z, (h ?? ground) + .5).y;
          if (!hit[at(k)]) continue;
          for (const y of Math.abs(h - ground) < .05 ? [h + .35] : [ground + .35, h + .35]) {
            const a = without.resolve(x, z, RADIUS, y, 1.5), ax = a.x, az = a.z;
            const b = withGuards.resolve(x, z, RADIUS, y, 1.5);
            if (Math.hypot(b.x - ax, b.z - az) > .01 && !known(r.id, x, z, y - ground)) found.set(`${r.id} ${Math.round(x / 5)} ${Math.round(z / 5)}`, { id: r.id, x, z, y });
          }
        }
      }
    }
  }
  return [...found.values()];
}
