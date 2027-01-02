import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Collision } from '../../src/world/Collision';
import { walkRailGuards } from '../../src/world/walkRailGuards';
import { decodeBase } from '../../src/data/worldCodec.mjs';
import { builtSolidParapets } from '../lib/solid-parapets';

/** Místa [x, z], kde zábrana ještě neudrží (lomy a sjezdy Barrandovského mostu); nové místo test shodí. */
const KNOWN = [[-1052.1, 5352.4], [-954.8, 5588.7]];

// Nakreslené svodidlo Barrandovského mostu, Dobříšské, 5. května a Jižní spojky: chodec ani auto jím neprojdou a dá se od něj vrátit.
describe('kolize svodidel dálničních mostů', () => {
  it('zastaví chodce i auto a nedrží je', async () => {
    const { bridges, terrain } = await builtSolidParapets();
    const base = decodeBase(new Uint8Array(readFileSync('public/data/world/base.bin')).buffer) as unknown as { bridges: { id: number; name?: string }[] };
    const ids = new Set(base.bridges.filter((b) => ['Barrandovský most', 'Dobříšská', '5. května', 'Jižní spojka'].includes(b.name ?? '')).map((b) => b.id));
    // Půlmetrové díly slouží jen jako místa zkoušky; kolizi níže drží sloučené úseky ze hry.
    const guards = walkRailGuards(bridges.walkRails.filter((r) => ids.has(r.span.id ?? 0)),
      (x, z, maxY) => Math.max(terrain.heightAt(x, z), bridges.deckAt(x, z, maxY) ?? -Infinity), undefined, [], 0);
    expect(guards.length).toBeGreaterThan(500);
    const c = new Collision(terrain, bridges, [], [], []);
    const through: string[] = [], held: string[] = [];
    let checked = 0;
    for (const g of guards) {
      const L = Math.hypot(g.bx - g.ax, g.bz - g.az);
      if (!L) continue;
      const mx = (g.ax + g.bx) / 2, mz = (g.az + g.bz) / 2;
      let nx = (g.bz - g.az) / L, nz = -(g.bx - g.ax) / L;
      // nápověda výšky 0,4 m nad patou: výš už groundAt pod horní deskou desku u nohou nebere (hra dává nejvýš 0,45)
      // ven míří strana, kde deska končí níž
      const level = (s: number) => c.groundAt(mx + nx * s, mz + nz * s, g.base + .4).y;
      if (level(.9) > level(-.9)) { nx = -nx; nz = -nz; }
      for (const radius of [.3, .9]) {
        let x = mx - nx * (radius + .6), z = mz - nz * (radius + .6);
        let y = c.groundAt(x, z, g.base + .4).y;
        if (Math.abs(y - g.base) > .4 || c.resolve(x, z, radius, y + .35, 1.4).hit) continue;
        checked++;
        const step = (dx: number, dz: number) => {
          const hit = c.resolve(x + dx, z + dz, radius, y + .35, 1.4);
          x = hit.x; z = hit.z; y = c.groundAt(x, z, y + .4).y;
        };
        for (let k = 0; k < 20; k++) step(nx * .2, nz * .2);
        if (g.base - y > 1) through.push(`${mx.toFixed(1)}, ${mz.toFixed(1)} r ${radius}`);
        const out = (x - mx) * nx + (z - mz) * nz;
        for (let k = 0; k < 8; k++) step(-nx * .2, -nz * .2);
        if (out < 0 && out - ((x - mx) * nx + (z - mz) * nz) < 1) held.push(`${mx.toFixed(1)}, ${mz.toFixed(1)} r ${radius}`);
      }
    }
    console.log('W díly', guards.length, 'kontrolováno', checked, 'prošlo', through.length, through.join(' | '), 'drží', held.length, held.join(' | '));
    expect(checked).toBeGreaterThan(500);
    const unknown = through.filter((p) => {
      const [x, z] = p.split(/[ ,]+/).map(Number);
      return !KNOWN.some(([kx, kz]) => Math.hypot(x - kx, z - kz) < 3);
    });
    expect(unknown).toEqual([]);
    expect(held).toEqual([]);
  }, 600_000);
});
