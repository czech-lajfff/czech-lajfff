// Web Worker budov okolí Prahy: stáhne buildings.bin, spočítá výšku terénu pod budovami (městský terén
// napojený na okolí, jako Terrain.heightAt), postaví vzdálené LOD1 a LOD2 všech dlaždic najednou a LOD0
// blízkých dlaždic na vyžádání. Hlavní vlákno jen nahrává hotové bufery.
import { decodeRegionBuildings, type RegionBuildingsData } from '../data/regionBuildingsCodec.mjs';
import type { TerrainData } from '../data/types';
import { blendedHeight } from './regionHeight';
import { buildTileLod0, buildTileLod1, buildTileLod2, type RBGeo } from './regionBuildingGeometry';
import { fetchArrayBufferWithTimeout, REGION_FETCH_TIMEOUT_MS } from './fetchTimeout';

export type RBWorkerReq =
  | { t: 'init'; url: string; city: TerrainData; region: TerrainData }
  | { t: 'tile'; tile: number };

/** souhrn vzdálených LOD: spojené bufery a rozsahy po dlaždicích */
export interface RBFar {
  position: Float32Array;
  color: Uint8Array;
  index: Uint32Array;
  /** po dlaždicích a LOD: [vStart, vCount, iStart, iCount] (vCount 0 = nic), koule [x, y, z, r] */
  ranges: { tile: number; lod: 1 | 2; v: number; vn: number; i: number; n: number; sphere: [number, number, number, number] }[];
}

export type RBWorkerMsg =
  | { t: 'progress' }
  | { t: 'ready'; tiles: { tx: number; tz: number; count: number; top: number }[]; tile: number; x0: number; z0: number; buildings: number; far: RBFar; ms: number }
  | { t: 'tile'; tile: number; geo: RBGeo | null }
  | { t: 'error'; message: string };

let data: RegionBuildingsData | null = null;
let base: Float32Array | null = null;
const post = (m: RBWorkerMsg, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

self.onmessage = async (e: MessageEvent<RBWorkerReq>) => {
  const m = e.data;
  try {
    if (m.t === 'init') {
      const t0 = performance.now();
      const buf = await fetchArrayBufferWithTimeout(m.url, REGION_FETCH_TIMEOUT_MS, 'Vypršel čas na načtení budov okolí',
        { onActivity: () => post({ t: 'progress' }) });
      const d = decodeRegionBuildings(buf);
      data = d;
      // výška pod budovou: nejnižší ze středu a rohů (budova se zapustí, ve svahu nevisí)
      const b = new Float32Array(d.x.length);
      for (let i = 0; i < b.length; i++) {
        const x = d.x[i], z = d.z[i], ca = Math.cos(d.a[i]), sa = Math.sin(d.a[i]), hl = d.l[i] / 2, hw = d.w[i] / 2;
        let y = blendedHeight(m.city, m.region, x, z);
        for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) y = Math.min(y, blendedHeight(m.city, m.region, x + ca * hl * su - sa * hw * sv, z + sa * hl * su + ca * hw * sv));
        b[i] = y;
      }
      base = b;
      // vzdálené LOD
      const geos: { tile: number; lod: 1 | 2; g: RBGeo }[] = [];
      const tiles = d.tiles.map((t, k) => {
        for (const lod of [1, 2] as const) {
          const g = lod === 1 ? buildTileLod1(d, b, t.start, t.count) : buildTileLod2(d, b, t.start, t.count);
          if (g) geos.push({ tile: k, lod, g });
        }
        let top = -Infinity;
        for (let i = t.start; i < t.start + t.count; i++) top = Math.max(top, b[i] + d.h[i]);
        return { tx: t.tx, tz: t.tz, count: t.count, top };
      });
      let nv = 0, ni = 0;
      for (const q of geos) { nv += q.g.position.length / 3; ni += q.g.index.length; }
      const far: RBFar = { position: new Float32Array(nv * 3), color: new Uint8Array(nv * 3), index: new Uint32Array(ni), ranges: [] };
      let v = 0, i = 0;
      for (const q of geos) {
        const vn = q.g.position.length / 3, n = q.g.index.length;
        far.position.set(q.g.position, v * 3);
        far.color.set(q.g.color, v * 3);
        far.index.set(q.g.index, i);
        far.ranges.push({ tile: q.tile, lod: q.lod, v, vn, i, n, sphere: q.g.sphere });
        v += vn; i += n;
      }
      post({ t: 'ready', tiles, tile: d.tile, x0: d.x0, z0: d.z0, buildings: d.x.length, far, ms: performance.now() - t0 }, [far.position.buffer, far.color.buffer, far.index.buffer]);
    } else if (m.t === 'tile') {
      if (!data || !base) return;
      const t = data.tiles[m.tile];
      const geo = t ? buildTileLod0(data, base, t.start, t.count) : null;
      const tr: Transferable[] = geo ? [geo.position.buffer, geo.color.buffer, geo.index.buffer, geo.normal!.buffer, geo.extra!.buffer] : [];
      post({ t: 'tile', tile: m.tile, geo }, tr);
    }
  } catch (err) {
    post({ t: 'error', message: (err as Error).message });
  }
};
