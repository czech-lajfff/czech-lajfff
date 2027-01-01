import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { createLandmarks } from '../../src/world/Landmarks';
import { SITE_RADIUS, siteRadius } from '../../src/world/landmarkQueue';
import { TOWERS } from '../../src/world/landmarkRules';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const data = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin'));
const terrain = new Terrain(dmr, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const bridges = new Bridges(base, terrain);

const tiles = new Map<string, ReturnType<typeof load> | null>();
function load(key: string) {
  const tile = decodeTile(data(`world/t_${key.replace(',', '_')}.bin`));
  const infos = tile.buildings.map((rec) => {
    let y = Infinity;
    for (let i = 0; i < rec.p.length; i += 2) y = Math.min(y, sampleHeight(dmr, rec.p[i], rec.p[i + 1]));
    return { rec, base: y + (rec.minH ?? 0), top: y + rec.h };
  });
  return { infos, roads: tile.roads };
}
const tile = (key: string) => {
  if (!tiles.has(key)) tiles.set(key, existsSync(`public/data/world/t_${key.replace(',', '_')}.bin`) ? load(key) : null);
  return tiles.get(key)!;
};

/** dlaždice, které stream považuje za okolí do `r` (WorldStream.wantedAround) */
function around(x: number, z: number, r: number): string[] {
  const out: string[] = [];
  for (let tz = Math.ceil((z - r) / 500) - 1; tz <= Math.floor((z + r) / 500); tz++)
    for (let tx = Math.ceil((x - r) / 500) - 1; tx <= Math.floor((x + r) / 500); tx++) {
      if (Math.hypot(Math.max(tx * 500 - x, 0, x - (tx + 1) * 500), Math.max(tz * 500 - z, 0, z - (tz + 1) * 500)) > r) continue;
      if (tile(`${tx},${tz}`)) out.push(`${tx},${tz}`);
    }
  return out;
}

/** jeden svět, ve kterém se památky staví po jedné; načtené jsou vždy jen dlaždice do zadaného poloměru */
function world(radiusOf: (key: string) => number) {
  const collision = new Collision(terrain, bridges);
  const loaded = new Map<string, NonNullable<ReturnType<typeof tile>>>();
  const buildings = { infosNear: (x: number, z: number, r: number) => [...loaded.values()].flatMap((t) => t.infos.filter((i) => Math.abs(i.rec.p[0] - x) <= r + 300 && Math.abs(i.rec.p[1] - z) <= r + 300)) };
  const landmarks = createLandmarks(new THREE.Scene(), collision, buildings as never, bridges, false);
  const added: unknown[] = [];
  const addSeg = collision.addSeg.bind(collision), addSolid = collision.addSolidFootprint.bind(collision);
  // `order` a `seen` jsou služební pole kolizí a závisejí na tom, kolik se toho nahrálo dřív
  collision.addSeg = (s, grid) => { added.push([s.ax, s.az, s.bx, s.bz, s.base, s.top, s.id]); addSeg(s, grid); };
  collision.addSolidFootprint = (id, ring, y0, y1) => { added.push([id, ring, y0, y1]); addSolid(id, ring, y0, y1); };
  let shape: number[] = [];
  const add = landmarks.batches.add.bind(landmarks.batches);
  landmarks.batches.add = (obj, lods, ...rest) => {
    shape = [obj, ...(lods ?? [])].map((o) => {
      let h = 0;
      o.updateMatrixWorld(true);
      o.traverse((m) => {
        const p = (m as THREE.Mesh).geometry?.getAttribute('position');
        if (p) for (let i = 0; i < p.array.length; i++) h = (Math.imul(h, 31) + Math.round(p.array[i] * 1000)) | 0;
        for (const e of m.matrixWorld.elements) h = (Math.imul(h, 31) + Math.round(e * 1000)) | 0;
      });
      return h;
    });
    return add(obj, lods, ...rest);
  };

  return (key: string) => {
    const site = TOWERS.find((t) => t.key === key)!, [x, z] = site.c;
    const want = around(x, z, radiusOf(key));
    for (const k of [...loaded.keys()]) if (!want.includes(k)) { loaded.delete(k); collision.removeTile(k); }
    for (const k of want) if (!loaded.has(k)) { const t = tile(k)!; loaded.set(k, t); collision.addTile(k, t.infos, t.roads); }
    added.length = 0;
    shape = [];
    landmarks.placePending({ isAreaLoaded: (px: number, pz: number) => px === x && pz === z, tilesNear: () => [] } as never, true);
    const half = Math.hypot(site.w, site.d) / 2;
    const surface: number[] = [];
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
      const px = x + (i * half) / 4, pz = z + (j * half) / 4;
      for (const f of collision.sportSurfaces) surface.push(f(px, pz) ?? -1e9);
      surface.push(collision.crownAt?.(px, pz, 1000) ?? -1e9);
    }
    return { placed: landmarks.towerOrigin(key), box: collision.modelBoxes.get(key), shape: [...shape], collision: JSON.stringify(added), surface };
  };
}

describe('poloměr dlaždic modelových památek', () => {
  it('s okolím podle půdorysu vyjde stejná pata, tvar i kolize jako s 220 m', () => {
    const full = world(() => SITE_RADIUS);
    const own = world((key) => { const t = TOWERS.find((q) => q.key === key)!; return siteRadius(t.w, t.d); });
    const differ: string[] = [];
    let built = 0;
    for (const t of TOWERS) {
      const a = full(t.key), b = own(t.key);
      if (a.placed !== undefined) built++;
      const parts = (['placed', 'box', 'shape', 'collision', 'surface'] as const).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
      if (parts.length) differ.push(`${t.key}: ${parts.join(' ')} (r=${Math.round(siteRadius(t.w, t.d))})`);
    }
    expect(differ).toEqual([]);
    expect(built).toBeGreaterThan(TOWERS.length - 5);
  }, 240_000);

  it('dlaždice s díly z OSM leží v poloměru', () => {
    const outside: string[] = [];
    for (const t of TOWERS) {
      const [x, z] = t.c, near = new Set(around(x, z, siteRadius(t.w, t.d)));
      for (const key of around(x, z, SITE_RADIUS)) if (!near.has(key) && tile(key)!.infos.some((i) => t.ids.includes(i.rec.id))) outside.push(`${t.key} ${key}`);
    }
    expect(outside).toEqual([]);
  });
});
