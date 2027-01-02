import { describe, expect, it } from 'vitest';
import { Collision } from '../../src/world/Collision';
import { kinkGuards, type KinkPiece } from '../../src/world/kinkGuards';
import { builtSolidParapets } from '../lib/solid-parapets';

describe('klíny v lomech zábran', () => {
  // díl po ose x a navazující díl zalomený o 10°; zábrana 5 m vlevo od osy na vnější straně lomu
  const turn = 10 * Math.PI / 180;
  const first: KinkPiece = { way: 1, side: 1, offset: 5, atStart: true, atEnd: true, span: { ax: 0, az: 0, bx: 10, bz: 0, ha: 5, hb: 5, hw: 5 } };
  const second: KinkPiece = { ...first, span: { ax: 10, az: 0, bx: 10 + 10 * Math.cos(turn), bz: 10 * Math.sin(turn), ha: 5, hb: 5, hw: 5 } };
  const guard = (ax: number, az: number, bx: number, bz: number) => ({ ax, az, bx, bz, base: 5, endBase: 5, top: 6, id: -1 });
  const guards = [guard(0, -5, 10, -5), guard(10 + 5 * Math.sin(turn), -5 * Math.cos(turn), 20, -2)];

  it('spojí jen sousední díly téže cesty a strany', () => {
    expect(kinkGuards([first, second], guards, () => 0)).toHaveLength(1);
    expect(kinkGuards([first, { ...second, way: 2 }], guards, () => 0)).toEqual([]);
    expect(kinkGuards([first, { ...second, side: -1 }], guards, () => 0)).toEqual([]);
  });
  it('nechá záměrný průchod, místo bez pádu i místo bez sousední kolize', () => {
    expect(kinkGuards([{ ...first, atEnd: false }, second], guards, () => 0)).toEqual([]);
    expect(kinkGuards([first, second], guards, () => 4.5)).toEqual([]);
    expect(kinkGuards([first, second], guards.slice(0, 1), () => 0)).toEqual([]);
  });

  it('na Vysočanské (5320, −2856) neprojde chodec ani auto', async () => {
    const { bridges, terrain } = await builtSolidParapets();
    const c = new Collision(terrain, bridges, [], [], []);
    // mezera mezi konci sousedních kusů na vnější straně lomu
    const x = (5318.71 + 5319.66) / 2, z = (-2853.8 - 2853.44) / 2, len = Math.hypot(.95, .36);
    let nx = -.36 / len, nz = .95 / len;
    if (nz < 0) { nx = -nx; nz = -nz; }
    for (const radius of [.3, .9]) {
      let px = x - nx * 3, pz = z - nz * 3, y = c.groundAt(px, pz, 54).y;
      const y0 = y;
      for (let k = 0; k < 30; k++) {
        const hit = c.resolve(px + nx * .2, pz + nz * .2, radius, y + .35, 1.4);
        px = hit.x; pz = hit.z; y = c.groundAt(px, pz, y + .5).y;
      }
      expect(y0 - y, `poloměr ${radius}`).toBeLessThan(1);
    }
  }, 120_000);
});
