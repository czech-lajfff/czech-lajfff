import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeBase, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { buildRoadGround, KIND, type RoadTileInput } from '../../src/roads/roadGeometry';
import { Polyline } from '../../src/core/util';
import { trainTrack } from '../../src/transit/railPaths';
import { mergeTransitData } from '../../src/transit/transitData';
import data from '../../src/data/noveSpojeni.json';
import { noveSpojeniArea, noveSpojeniMasonry, noveSpojeniRails, noveSpojeniTracks } from '../../src/world/noveSpojeniViaduct';
import { seifertovaAxis, seifertovaMasonry, seifertovaOutline, seifertovaRails, seifertovaTracks } from '../../src/world/seifertovaViaduct';
import { builtSolidParapets } from '../lib/solid-parapets';

const { bridges, terrain } = await builtSolidParapets();
const base = decodeBase(unpackWorldSync(readFileSync('public/data/world/base.bin'))) as any;
const rails = [...base.bridgeRails.filter((r: any) => noveSpojeniRails.has(r.id)), ...noveSpojeniTracks];
const level = 209.9 - terrain.waterLevelAsl;
// Nad Seifertovou nese vlaky jedna společná deska, ne pás s číslem cesty.
const height = (x: number, z: number, id: number) => (seifertovaRails.has(id) ? Math.max(bridges.deckAt(x, z) ?? -Infinity, terrain.heightAt(x, z))
  : bridges.deckAt(x, z, undefined, id) ?? terrain.heightAt(x, z));

describe('estakáda přes Masarykovo nádraží', () => {
  it('všechny koleje jsou v niveletě, jen kde násep dosedá do kopce, jdou po terénu', () => {
    expect(data.bridges.length).toBeGreaterThan(30);
    let seen = 0;
    for (const r of rails) {
      const p = seifertovaAxis(r.p);
      for (let i = 0; i < p.length; i += 2) {
        seen++;
        const want = Math.max(level, terrain.heightAt(p[i], p[i + 1]));
        expect(Math.abs(height(p[i], p[i + 1], r.id) - want), `${r.id} u ${p[i].toFixed(0)}, ${p[i + 1].toFixed(0)}`).toBeLessThan(0.25);
      }
    }
    expect(seen).toBeGreaterThan(600);
  });
  it('vlak od Seifertovy k tunelu nenarazí na schod', () => {
    const all = [...rails, ...base.bridgeRails.filter((r: any) => seifertovaRails.has(r.id)), ...seifertovaTracks];
    for (const r of all) {
      const p = seifertovaAxis(r.p);
      for (let i = 2; i < p.length; i += 2) {
        const run = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
        // jen na estakádě a náspech: severovýchodně od x 1260
        if (run < 1 || p[i] < 1260 || p[i] > 1764) continue;
        const rise = Math.abs(height(p[i], p[i + 1], r.id) - height(p[i - 2], p[i - 1], r.id));
        expect(rise / run, `${r.id} u ${p[i].toFixed(0)}, ${p[i + 1].toFixed(0)}`).toBeLessThan(0.1);
      }
    }
  });
  it('linky vlaků projedou od Seifertovy až k portálům tunelů bez pádu a schodu', () => {
    const json = (f: string) => JSON.parse(readFileSync('public/data/' + f, 'utf8'));
    const transit = mergeTransitData(json('transit.json'), json('transit-osm.json'));
    const seen = new Set<string>();
    let points = 0;
    /** bod uvnitř desky nebo náspu; linky po zemi vedle estakády sem nepatří */
    const quads = [data.deck, data.sw, data.ne].flatMap((rows) => rows.slice(1).map((r, i) => [rows[i][0], rows[i][1], r[0], r[1], r[2], r[3], rows[i][2], rows[i][3]]));
    const on = (x: number, z: number) => quads.some((q) => {
      let inside = false;
      for (let i = 0, j = 3; i < 4; j = i++) {
        const [ax, az, bx, bz] = [q[2 * i], q[2 * i + 1], q[2 * j], q[2 * j + 1]];
        if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
      }
      return inside;
    });
    for (const route of transit.routes.filter((r) => r.mode === 'rail')) for (const variant of route.variants) {
      const { p, tunnels } = trainTrack(route, variant), line = new Polyline(Array.from(p));
      let previous: number | null = null;
      for (let s = 0; s < line.length; s += 2) {
        const [x, z] = line.sample(s);
        // estakáda, násep a zářez; v tunelu vlak není vidět
        if (x > 1764 || !on(x, z) || tunnels?.some(([a, b]) => s >= a && s <= b)) { previous = null; continue; }
        const y = bridges.deckAt(x, z) ?? terrain.heightAt(x, z), key = `${x.toFixed(0)}_${z.toFixed(0)}`;
        if (!seen.has(key)) {
          seen.add(key);
          points++;
          expect(y, `${route.id} u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeGreaterThan(level - 0.3);
          expect(y, `${route.id} u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeLessThan(level + 0.8);
        }
        if (previous !== null) expect(Math.abs(y - previous) / 2, `${route.id} u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeLessThan(0.1);
        previous = y;
      }
    }
    expect(points).toBeGreaterThan(150);
  });
  it('dlaždice nakreslí každou kolej na desce', () => {
    let seen = 0;
    for (const [tx, tz] of [[2, -1], [2, 0], [3, -1]]) {
      const tile = decodeTile(unpackWorldSync(readFileSync(`public/data/world/t_${tx}_${tz}.bin`)));
      const geo = buildRoadGround({ rect: { minX: tx * 500, minZ: tz * 500, maxX: tx * 500 + 500, maxZ: tz * 500 + 500 }, roads: [], rails: tile.rails,
        way: () => undefined, junctions: new Map(), crossings: [], stops: [], height: () => 0 } as unknown as RoadTileInput).filter((g) => !!g);
      const covered = (x: number, z: number) => geo.some((g) => {
        for (let i = 0; i < g.index.length; i += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => g.index[i + k]);
          if (g.road[4 * a + 3] >> 8 !== KIND.tram) continue;
          const side = (p: number, q: number) => (g.position[3 * q] - g.position[3 * p]) * (z - g.position[3 * p + 2]) - (g.position[3 * q + 2] - g.position[3 * p + 2]) * (x - g.position[3 * p]);
          const u = side(a, b), v = side(b, c), w = side(c, a);
          if ((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)) return true;
        }
        return false;
      });
      for (const r of tile.rails) {
        if (!noveSpojeniRails.has(r.id) || r.tunnel) continue;
        for (let i = 2; i < r.p.length; i += 2) {
          const x = (r.p[i - 2] + r.p[i]) / 2, z = (r.p[i - 1] + r.p[i + 1]) / 2;
          if (!noveSpojeniArea(x, z)) continue;
          seen++;
          expect(covered(x, z), `${r.id} u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBe(true);
        }
      }
    }
    expect(seen).toBeGreaterThan(100);
  });
});

/** nejvyšší vodorovná plocha z trojúhelníků nad bodem */
function surface(P: ArrayLike<number>, x: number, z: number) {
  let top = -Infinity;
  for (let i = 0; i < P.length; i += 9) {
    const side = (p: number, q: number) => (P[q] - P[p]) * (z - P[p + 2]) - (P[q + 2] - P[p + 2]) * (x - P[p]);
    const u = side(i + 3, i + 6), v = side(i + 6, i), w = side(i, i + 3), sum = u + v + w;
    if (sum && ((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0))) top = Math.max(top, (u * P[i + 1] + v * P[i + 4] + w * P[i + 7]) / sum);
  }
  return top;
}
/** bod `s` metrů od Seifertovy k severovýchodu, `o` napříč */
const along = (s: number, o: number) => [1245 + s * 0.57 + o * 0.82, 160 - s * 0.82 + o * 0.57];

describe('štěrk u napojení Seifertovy a estakády', () => {
  it('terén loží estakády neprostupuje', () => {
    const bed = noveSpojeniMasonry(terrain, []).bed.getAttribute('position').array;
    let seen = 0;
    for (let s = 70; s <= 100; s += 0.7) for (let o = -20; o <= 20; o += 0.7) {
      const [x, z] = along(s, o), y = surface(bed, x, z);
      if (y === -Infinity) continue;
      seen++;
      expect(terrain.heightAt(x, z) - y, `s ${s.toFixed(0)}, o ${o.toFixed(0)}`).toBeLessThan(0.03);
    }
    expect(seen).toBeGreaterThan(300);
  }, 60_000);
  it('lože a boční pásy na sebe navazují bez svislé škvíry', () => {
    const m = noveSpojeniMasonry(terrain, []), top = 209.9 - terrain.waterLevelAsl - 0.06;
    const faces: number[][] = [];
    for (const g of [m.bed, m.body]) {
      const P = g.getAttribute('position').array;
      for (let i = 0; i < P.length; i += 9) {
        const t = Array.from({ length: 9 }, (_, k) => P[i + k]);
        // jen vršek: plochy u nivelety, které nejsou svislé
        const area = (t[3] - t[0]) * (t[8] - t[2]) - (t[6] - t[0]) * (t[5] - t[2]);
        if (Math.abs(area) > 1e-3 && Math.min(t[1], t[4], t[7]) > top - 0.2) faces.push(t);
      }
    }
    /** výšky vršku všude tam, kde bod leží na hraně nebo uvnitř plochy */
    const heights = (x: number, z: number) => faces.flatMap((t) => {
      const d = (t[3] - t[0]) * (t[8] - t[2]) - (t[6] - t[0]) * (t[5] - t[2]);
      const v = ((x - t[0]) * (t[8] - t[2]) - (t[6] - t[0]) * (z - t[2])) / d, w = ((t[3] - t[0]) * (z - t[2]) - (x - t[0]) * (t[5] - t[2])) / d;
      return v > -1e-4 && w > -1e-4 && v + w < 1 + 1e-4 ? [t[1] + (t[4] - t[1]) * v + (t[7] - t[1]) * w] : [];
    });
    const P = m.bed.getAttribute('position').array, seen = new Set<string>(), steps: string[] = [];
    for (let i = 0; i < P.length; i += 3) {
      const x = P[i], z = P[i + 2], key = `${x.toFixed(2)},${z.toFixed(2)}`;
      if (seen.has(key) || terrain.heightAt(x, z) > top + 0.5) continue;
      seen.add(key);
      const y = heights(x, z);
      if (Math.max(...y) - Math.min(...y) > 0.01) steps.push(`${key}: ${(Math.max(...y) - Math.min(...y)).toFixed(3)}`);
    }
    expect(seen.size).toBeGreaterThan(300);
    expect(steps).toEqual([]);
  }, 60_000);
  it('za jihozápadním koncem desky pokračuje štěrk nepravidelným okrajem', () => {
    const bundle = [...base.bridgeRails.filter((r: any) => seifertovaRails.has(r.id)), ...seifertovaTracks];
    const bed = seifertovaMasonry(terrain, [], bundle).bed.getAttribute('position').array;
    const [[start, lo, hi]] = seifertovaOutline(bundle);
    const reach = [0.15, 0.3, 0.45, 0.6, 0.75, 0.9].map((k) => {
      let d = 0;
      while (surface(bed, ...along(start - d - 0.25, lo + (hi - lo) * k) as [number, number]) > -Infinity) d += 0.25;
      return d;
    });
    expect(Math.min(...reach)).toBeGreaterThanOrEqual(1.75);
    expect(Math.max(...reach) - Math.min(...reach)).toBeGreaterThan(3);
  });
});
