import { readFileSync } from 'node:fs';
import { Color, type Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeBase } from '../../src/data/worldCodec.mjs';
import { MERGED_LINK, offMain, SHARED_MEDIAN } from '../../src/world/highDecks';
import { builtSolidParapets } from '../lib/solid-parapets';

const base = decodeBase(new Uint8Array(readFileSync('public/data/world/base.bin')).buffer);

describe('Jižní spojka u Spořilovské: překrývající se směry', () => {
  const built = builtSolidParapets();

  it('mezi směry stojí svodidlo uprostřed pásu a neleží ve vozovce', { timeout: 120_000 }, async () => {
    const { bridges } = await built;
    const { parapets } = bridges as unknown as { parapets: { ax: number; az: number; bx: number; bz: number }[] };
    const railAt = (x: number, z: number) => parapets.some(({ ax, az, bx, bz }) => {
      const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - ax - dx * t, z - az - dz * t) < .5;
    });
    const axis = new Polyline(Array.from(base.bridges.find((b) => b.id === SHARED_MEDIAN.id)!.p));
    const others = SHARED_MEDIAN.opposite.map((id) => new Polyline(Array.from(base.bridges.find((b) => b.id === id)!.p)));
    for (let s = 8; s < axis.length - 8; s += 4) {
      const [x, z, heading] = axis.sample(s);
      const at = (o: number): [number, number] => [x + Math.cos(heading) * o, z - Math.sin(heading) * o];
      const away = (o: number) => Math.min(...others.map((line) => line.project(...at(o)).d));
      const side = away(SHARED_MEDIAN.offset) < away(-SHARED_MEDIAN.offset) ? 1 : -1;
      // Vozovka má 7 m od osy na obě strany, svodidlo leží mezi nimi.
      expect(away(side * SHARED_MEDIAN.offset), `${s}`).toBeGreaterThan(7);
      expect(railAt(...at(side * SHARED_MEDIAN.offset)), `${s}`).toBe(true);
    }
  });

  it('ve vozovce, kam se sjezd připojuje, nestojí parapet', { timeout: 120_000 }, async () => {
    const { bridges } = await built;
    const { parapets } = bridges as unknown as { parapets: { ax: number; az: number; bx: number; bz: number; top: number }[] };
    const main = new Polyline(Array.from(base.bridges.find((b) => b.id === MERGED_LINK.into)!.p));
    const standing = parapets.filter((p) => {
      const at = main.project((p.ax + p.bx) / 2, (p.az + p.bz) / 2);
      return p.top > 43 && p.top < 45 && at.s > .5 && at.s < main.length - .5 && at.d < MERGED_LINK.half - .3;
    });
    expect(standing).toEqual([]);
  });

  it('nakreslená krajní čára sjezdu končí na okraji hlavní vozovky', { timeout: 120_000 }, async () => {
    const { bridges } = await built;
    const [link, main] = [MERGED_LINK.id, MERGED_LINK.into].map((id) => new Polyline(Array.from(base.bridges.find((b) => b.id === id)!.p)));
    const paint = new Color('#cdc7ab'), nearest: number[] = [];
    bridges.group.traverse((object) => {
      const { position, color } = (object as Mesh).geometry?.attributes ?? {};
      if (!color) return;
      for (let i = 0; i < position.count; i++) {
        if (Math.abs(color.getX(i) - paint.r) + Math.abs(color.getY(i) - paint.g) + Math.abs(color.getZ(i) - paint.b) > .02) continue;
        const p = link.project(position.getX(i), position.getZ(i));
        // Vrcholy krajních čar sjezdu: 3,15 m od jeho osy, mimo konce, kde se sjezd napojuje.
        if (Math.abs(p.d - 3.15) < .1 && p.s > 1 && p.s < link.length - 1) {
          const m = main.project(position.getX(i), position.getZ(i)).d;
          // Vlastní krajní čára hlavní vozovky (6,65 m od osy, široká 0,2 m) tudy vede taky.
          if (Math.abs(m - 6.55) > .02 && Math.abs(m - 6.75) > .02) nearest.push(m);
        }
      }
    });
    expect(nearest.length).toBeGreaterThan(0);
    expect(Math.min(...nearest)).toBeGreaterThan(MERGED_LINK.half - .15);
    expect(Math.min(...nearest)).toBeLessThan(MERGED_LINK.half + .15);
  });

  it('krajní čára sjezdu se dělí přesně na okraji hlavní vozovky', () => {
    const [link, main] = [MERGED_LINK.id, MERGED_LINK.into].map((id) => new Polyline(Array.from(base.bridges.find((b) => b.id === id)!.p)));
    let parts = 0;
    for (const offset of [-3.15, 3.15]) {
      const away = (s: number) => {
        const [x, z, heading] = link.sample(s);
        return main.project(x + Math.cos(heading) * offset, z - Math.sin(heading) * offset).d;
      };
      const drawn = offMain(0, link.length, (s) => away(s) < MERGED_LINK.half);
      parts += drawn.length;
      for (let s = .05; s < link.length; s += .1) {
        const kept = drawn.some(([from, to]) => s >= from && s <= to);
        if (Math.abs(away(s) - MERGED_LINK.half) > .01) expect(kept, `${offset} ${s.toFixed(2)}`).toBe(away(s) > MERGED_LINK.half);
      }
    }
    // Aspoň jedna krajní čára vede zčásti po hlavní vozovce a zčásti mimo ni.
    expect(parts).toBeGreaterThan(0);
  });

  it('úsek přes okraj zachová jen část mimo vozovku', () => {
    const [[from, to], ...rest] = offMain(0, 10, (s) => s < 4);
    expect(rest).toEqual([]);
    expect(from).toBeCloseTo(4, 2);
    expect(to).toBe(10);
    expect(offMain(0, 10, () => true)).toEqual([]);
    expect(offMain(0, 10, () => false)).toEqual([[0, 10]]);
  });
});
