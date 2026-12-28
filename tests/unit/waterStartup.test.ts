import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase } from '../../src/data/worldCodec.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { RiverMask, cutSegments, piecePool } from '../../src/world/river';

const base = decodeBase(readFileSync('public/data/world/base.bin'));
const river = readRiver()!;
const mask = new RiverMask(base.water, river, river.bbox);

describe('úsek kusu vody při stavbě hladiny', () => {
  it('úsek kusu vody u jezu: vyřazené vzdálené úsečky nemění výsledek', () => {
    const segs = cutSegments(mask.cuts);
    let seed = 11, near = 0;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let n = 0; n < 6000; n++) {
      const [ax, az, bx, bz] = segs[n % segs.length], t = rnd();
      const x = ax + (bx - ax) * t + (rnd() - 0.5) * 30, z = az + (bz - az) * t + (rnd() - 0.5) * 30;
      // průchod všemi úsečkami: nejbližší do 9 m posune vzorek 9 m od své přímky
      let best = Infinity, s: number[] | undefined;
      for (const g of segs) {
        const dx = g[2] - g[0], dz = g[3] - g[1], l2 = dx * dx + dz * dz;
        if (l2 < 1e-9) continue;
        const u = Math.max(0, Math.min(1, ((x - g[0]) * dx + (z - g[1]) * dz) / l2)), d = Math.hypot(x - g[0] - dx * u, z - g[1] - dz * u);
        if (d < best) { best = d; s = g; }
      }
      let cx = x, cz = z;
      if (s && best < 9) {
        const dx = s[2] - s[0], dz = s[3] - s[1], len = Math.hypot(dx, dz);
        let nx = -dz / len, nz = dx / len;
        const sd = (cx - s[0]) * nx + (cz - s[1]) * nz;
        if (sd < 0) { nx = -nx; nz = -nz; }
        cx += nx * (9 - Math.abs(sd)); cz += nz * (9 - Math.abs(sd));
        near++;
      }
      expect(piecePool(mask, [x, z, x, z, x, z], segs), `${x}, ${z}`).toBe(mask.poolNear((cx + cx + cx) / 3, (cz + cz + cz) / 3, 3));
    }
    expect(near).toBeGreaterThan(1000);
  });
});
