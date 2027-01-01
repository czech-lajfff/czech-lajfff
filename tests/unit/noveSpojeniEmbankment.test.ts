import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { Collision } from '../../src/world/Collision';
import { loadedSpot } from '../../src/interiors/interiorExit';
import { noveSpojeniFloors, noveSpojeniLow, noveSpojeniMasonry, NOVE_SPOJENI_DEPTH, noveSpojeniLevel, noveSpojeniTracks } from '../../src/world/noveSpojeniViaduct';
import { walker } from '../lib/bridgeWalk';
import { builtSolidParapets } from '../lib/solid-parapets';

const { bridges, terrain } = await builtSolidParapets();
const collision = new Collision(terrain, bridges, [], [], []);
const under = noveSpojeniLevel(terrain) - NOVE_SPOJENI_DEPTH;
/** Středy buněk, kde je pod deskou místo aspoň pro hlavu kamery a přesto málo. */
const inside = noveSpojeniLow(terrain).cells
  .map((p) => [0, 1].map((o) => p.reduce((sum, v, i) => i % 2 === o ? sum + v : sum, 0) * 2 / p.length) as [number, number])
  .filter(([x, z]) => under - terrain.heightAt(x, z) > 0.6);

describe('násep pod nízkým koncem estakády', () => {
  it('čelo je souvislý obrys bez zubů: každý díl navazuje a není kolmo zalomený po mřížce', () => {
    const { edges } = noveSpojeniLow(terrain);
    const ends = new Map<string, number>();
    for (const e of edges) for (const i of [0, 2]) { const k = `${e[i].toFixed(2)},${e[i + 1].toFixed(2)}`; ends.set(k, (ends.get(k) ?? 0) + 1); }
    // Volné konce zbývají jen tam, kde obrys přechází do svahu nad čelem.
    for (const [k, n] of ends) if (n === 1) {
      const [x, z] = k.split(',').map(Number);
      expect(under - terrain.heightAt(x, z), k).toBeLessThan(0);
    }
  });
  it('jeden sdílený výpočet dá stejné zdi, pevné hmoty, plochy i zdivo jako dva samostatné', () => {
    const low = noveSpojeniLow(terrain), before = structuredClone(low);
    const build = (shared?: typeof low) => {
      const walls: Parameters<typeof noveSpojeniMasonry>[1] = [], solids: NonNullable<Parameters<typeof noveSpojeniMasonry>[2]> = [];
      const { body, bed } = noveSpojeniMasonry(terrain, walls, solids, shared);
      const floors = noveSpojeniFloors(terrain, shared).map(({ floorAt, ...box }) => ({
        ...box, heights: [0.25, 0.5, 0.75].map((t) => floorAt(box.ax + (box.bx - box.ax) * t, box.az + (box.bz - box.az) * t)),
      }));
      return { walls, solids, floors, body: body.getAttribute('position').array, bed: bed.getAttribute('position').array };
    };
    const own = build(), shared = build(low);
    expect(shared).toEqual(own);
    expect(shared.floors.length).toBeGreaterThan(20);
    expect(low).toEqual(before);
  }, 60_000);

  it('uložená poloha pod deskou se při načtení přesune ven z náspu', () => {
    expect(inside.length).toBeGreaterThan(20);
    for (const [x, z] of inside) {
      const y = terrain.heightAt(x, z);
      const at = loadedSpot(collision, x, z, y + 0.5);
      const ground = collision.groundAt(at.x, at.z, at.heightHint).y;
      expect(collision.inside(at.x, at.z, ground + 0.5), `${x.toFixed(1)}, ${z.toFixed(1)} → ${at.x.toFixed(1)}, ${at.z.toFixed(1)}`).toBe(false);
      expect(Math.hypot(at.x - x, at.z - z)).toBeLessThan(40);
    }
  });

  it('násep nezakrývá cestu, chodník ani kolej po zemi z OpenStreetMap', () => {
    const cells = noveSpojeniLow(terrain).cells;
    const within = (p: number[], x: number, z: number) => {
      let hit = false;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > z) !== (p[j + 1] > z) && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) hit = !hit;
      return hit;
    };
    const files = new Set(cells.map((p) => `t_${Math.floor(p[0] / 500)}_${Math.floor(p[1] / 500)}.bin`));
    const covered = new Set<string>();
    for (const file of files) {
      const tile = decodeTile(new Uint8Array(readFileSync('public/data/world/' + file)).buffer);
      for (const way of [...tile.roads, ...tile.rails] as { id?: number; p: ArrayLike<number>; bridge?: 1; tunnel?: 1 }[]) {
        // Vlastní koleje estakády vedou po desce, ne pod ní.
        if (way.bridge || way.tunnel || noveSpojeniTracks.some((t) => t.id === way.id)) continue;
        for (let i = 2; i < way.p.length; i += 2) {
          const dx = way.p[i] - way.p[i - 2], dz = way.p[i + 1] - way.p[i - 1], n = Math.ceil(Math.hypot(dx, dz) / .25) || 1;
          for (let k = 0; k <= n; k++) {
            const x = way.p[i - 2] + dx * k / n, z = way.p[i - 1] + dz * k / n;
            if (cells.some((p) => within(p, x, z))) covered.add(`${way.id ?? file} u ${x.toFixed(0)}, ${z.toFixed(0)}`.replace(/ u .*/, ` u ${x.toFixed(0)}`));
          }
        }
      }
    }
    expect([...covered]).toEqual([]);
  });
  it('pěšky se pod desku do náspu nedá dojít z žádné strany', () => {
    const player = walker(collision);
    const got: string[] = [];
    for (const [x, z] of inside.filter((_, i) => i % 4 === 0)) for (let a = 0; a < 8; a++) {
      const yaw = a * Math.PI / 4, sx = x - Math.sin(yaw) * 14, sz = z - Math.cos(yaw) * 14;
      const y = terrain.heightAt(sx, sz);
      if (collision.inside(sx, sz, y + .5) || collision.resolve(sx, sz, .35, y).hit) continue;
      player.spawn(sx, sz, yaw, y + .5);
      for (let i = 0; i < 120; i++) player.update(.05, yaw);
      const { x: px, y: py, z: pz } = player.pos;
      if (py < under - .6 && collision.inside(px, pz, py + .5)) got.push(`${px.toFixed(1)}, ${pz.toFixed(1)} od ${sx.toFixed(1)}, ${sz.toFixed(1)} y ${py.toFixed(1)} start ${y.toFixed(1)} mode ${player.moveState} walls ${bridges.walls.filter((w) => Math.abs((w.ax + w.bx) / 2 - px) < 6 && Math.abs((w.az + w.bz) / 2 - pz) < 6).length}`);
    }
    expect(got).toEqual([]);
  });
});
