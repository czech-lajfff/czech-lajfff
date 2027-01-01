import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeBase, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { buildRoadGround, KIND, type RoadTileInput } from '../../src/roads/roadGeometry';
import { negrelliBranches, negrelliDeck, negrelliRails } from '../../src/world/negrelliViaduct';
import { builtSolidParapets } from '../lib/solid-parapets';

const { bridges, terrain } = await builtSolidParapets();
const base = decodeBase(unpackWorldSync(readFileSync('public/data/world/base.bin'))) as any;

describe('koleje na Negrelliho viaduktu kreslí dlaždice', () => {
  const build = (rect: { minX: number; minZ: number; maxX: number; maxZ: number }, rails: unknown[]) =>
    buildRoadGround({ rect, roads: [], rails, bridgeRails: base.bridgeRails, way: () => undefined, junctions: new Map(), crossings: [], stops: [],
      height: (x: number, z: number) => terrain.heightAt(x, z) } as unknown as RoadTileInput).filter((g) => !!g);
  // štěrkové pásy dlaždic, které viadukt protíná, a pro srovnání tytéž osy nakreslené vcelku
  const tiles = [[2, -3], [2, -2], [2, -1], [3, -1]].flatMap(([tx, tz]) => build({ minX: tx * 500, minZ: tz * 500, maxX: tx * 500 + 500, maxZ: tz * 500 + 500 },
    decodeTile(unpackWorldSync(readFileSync(`public/data/world/t_${tx}_${tz}.bin`))).rails));
  const whole = build({ minX: 0, minZ: -2000, maxX: 2500, maxZ: 500 }, []);
  /** nejvyšší výška štěrku nad bodem, null = tam žádný není */
  const ballast = (x: number, z: number, geo = tiles) => {
    let top: number | null = null;
    for (const g of geo) for (let i = 0; i < g.index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => g.index[i + k]);
      if (g.road[4 * a + 3] >> 8 !== KIND.tram) continue;
      const P = g.position, side = (p: number, q: number) => (P[3 * q] - P[3 * p]) * (z - P[3 * p + 2]) - (P[3 * q + 2] - P[3 * p + 2]) * (x - P[3 * p]);
      const u = side(b, c), v = side(c, a), w = side(a, b), sum = u + v + w;
      if (!sum || !((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0))) continue;
      const y = (u * P[3 * a + 1] + v * P[3 * b + 1] + w * P[3 * c + 1]) / sum;
      if (top === null || y > top) top = y;
    }
    return top;
  };
  it('pod každou kolejí je štěrk na mostovce, ne pod ní', () => {
    let seen = 0;
    for (const r of base.bridgeRails) {
      if (!negrelliRails.has(r.id) || negrelliBranches.has(r.id)) continue;
      for (let i = 2; i < r.p.length; i += 2) {
        const x = (r.p[i - 2] + r.p[i]) / 2, z = (r.p[i - 1] + r.p[i + 1]) / 2, deck = bridges.deckAt(x, z, undefined, r.id);
        if (deck === null) continue;
        seen++;
        const y = ballast(x, z);
        expect(y, `${r.id} u ${x.toFixed(0)}, ${z.toFixed(0)}: chybí`).not.toBeNull();
        expect(y!, `${r.id} u ${x.toFixed(0)}, ${z.toFixed(0)}: pod deskou ${deck}`).toBeGreaterThan(deck - 0.02);
        expect(y!, `${r.id} u ${x.toFixed(0)}, ${z.toFixed(0)}: nad deskou ${deck}`).toBeLessThan(deck + 0.4);
      }
    }
    expect(seen).toBeGreaterThan(90);
  });
  it('rozdělení na dlaždice nedělá škvíry ani na bocích pásu v lomech osy', () => {
    const gaps: string[] = [];
    for (const { p } of negrelliDeck(base.bridgeRails, terrain).lines) for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2], az = p[i - 1], len = Math.hypot(p[i] - ax, p[i + 1] - az), ux = (p[i] - ax) / len, uz = (p[i + 1] - az) / len;
      // Koncové řezy dvou kusů osy se mohou rozejít v kterémkoli lomu: hustě u obou konců každého dílu.
      const near = [0.02, 0.1, 0.25, 0.5, 1].flatMap((d) => [d, len - d]).filter((s) => s > 0 && s < len);
      for (const s of near) for (const u of [-1.45, 0, 1.45]) {
        const x = ax + ux * s - uz * u, z = az + uz * s + ux * u;
        if (ballast(x, z) === null && ballast(x, z, whole) !== null) gaps.push(`${x.toFixed(2)}, ${z.toFixed(2)}`);
      }
    }
    expect(gaps).toEqual([]);
  }, 60_000);
  it('výška kolejí odpovídá desce po celé délce os', () => {
    for (const { id, p } of negrelliDeck(base.bridgeRails, terrain).lines) {
      const { level } = negrelliDeck(base.bridgeRails, terrain);
      for (let i = 2; i < p.length; i += 2) {
        const x = (p[i - 2] + p[i]) / 2, z = (p[i - 1] + p[i + 1]) / 2, deck = bridges.deckAt(x, z, undefined, id);
        if (deck !== null) expect(Math.abs(level(x, z)! - deck), `${id} u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeLessThan(0.3);
      }
    }
  });
});
