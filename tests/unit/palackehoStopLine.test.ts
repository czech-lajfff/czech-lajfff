// Stopčára na severním předmostí Palackého mostu (way/996102489) nesmí přejíždět přes obrubník na chodník.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeRoads, EDGE } from '../../src/data/roadCodec.mjs';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { innerLanes } from '../../src/roads/innerStops';
import { buildRoadTile, KIND, stopLineEnd } from '../../src/roads/roadGeometry';
import { signalStops } from '../../src/roads/signals';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { onPalackehoApron, PALACKEHO_APRON, PALACKEHO_FRAME as f } from '../../src/world/palackehoLayout';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);
const apronRoadHalf = (s: number) => PALACKEHO_APRON.near[1] + (PALACKEHO_APRON.far[1] - PALACKEHO_APRON.near[1]) * s / PALACKEHO_APRON.far[0] - 0.27;

function cityStops() {
  const gBuf = read('roads.bin');
  const g = decodeRoads(gBuf.buffer.slice(gBuf.byteOffset, gBuf.byteOffset + gBuf.byteLength), null);
  const N = g.nodes.x.length, E = g.edges.a.length;
  const deg = new Uint16Array(N), nw = new Float32Array(N);
  for (let e = 0; e < E; e++) {
    if (!(g.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B))) continue;
    const w = g.ways.w[g.edges.way[e]];
    for (const n of [g.edges.a[e], g.edges.b[e]]) { deg[n]++; if (w > nw[n]) nw[n] = w; }
  }
  const stops = signalStops(g, deg, nw, undefined, innerLanes(g, deg, nw));
  return { g, stops };
}

describe('stopčára na předmostí Palackého mostu', () => {
  it('zůstává celá uvnitř vozovky před obrubníkem a v jízdním pruhu se nezkracuje', () => {
    const { g, stops } = cityStops();
    const apronStop = stops.find((st) => g.ways.id[g.edges.way[st.edge]] === 996102489)!;
    expect(apronStop).toBeDefined();

    const base = decodeBase(read('world/base.bin'));
    const terrain = new Terrain(decodeTerrain(read('terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
    const tb = read('world/t_-2_3.bin');
    const tile = decodeTile(tb.buffer.slice(tb.byteOffset, tb.byteOffset + tb.byteLength));
    const rect = { minX: -500 * 2, minZ: 500 * 3, maxX: -500 * 1, maxZ: 500 * 4 };
    const geo = buildRoadTile({
      rect,
      roads: tile.roads,
      rails: tile.rails,
      way: (id) => ({ t: 'residential', oneway: true, id } as never),
      junctions: new Map(),
      joins: new Map(),
      crossings: [],
      stops: [apronStop],
      height: (x, z) => terrain.heightAt(x, z),
    });

    // Všechny vrcholy KIND.stopline na předmostí musí ležet uvnitř vozovky (|o| <= r(s) - 0,27)
    let count = 0, maxOver = -Infinity, minU = Infinity, maxU = -Infinity;
    const fx = Math.sin(apronStop.h), fz = Math.cos(apronStop.h), rx = -fz, rz = fx;
    for (const q of geo) {
      if (!q) continue;
      const n = q.road.length / 4;
      for (let i = 0; i < n; i++) {
        const kind = (q.road[i * 4 + 3] >>> 8) & 15;
        if (kind !== KIND.stopline) continue;
        count++;
        const x = q.position[i * 3], z = q.position[i * 3 + 2];
        const s = f.station(x, z), o = f.offset(x, z);
        if (onPalackehoApron(s, o)) maxOver = Math.max(maxOver, Math.abs(o) - apronRoadHalf(s));
        const u = (x - apronStop.x) * rx + (z - apronStop.z) * rz;
        minU = Math.min(minU, u);
        maxU = Math.max(maxU, u);
      }
    }
    expect(count).toBeGreaterThanOrEqual(4);
    expect(maxOver, 'přesah stopčáry přes vnitřní hranu obrubníku (m)').toBeLessThanOrEqual(0.001);
    // Jízdní pruh na straně u0 zůstává celý (nezkrácen), vnější strana končí těsně u obrubníku
    expect(minU).toBeCloseTo(apronStop.u0, 2);
    expect(maxU).toBeGreaterThan(1.2);
  });

  it('žádnou jinou stopčáru ve městě nezkrátí', () => {
    const stops = cityStops().stops;
    const changed = stops.filter((st) => stopLineEnd(st) !== st.u1 - 0.3);
    expect(stops.length).toBeGreaterThan(2000);
    expect(changed.map((st) => [st.x, st.z])).toHaveLength(1);
  });
});
