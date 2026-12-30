// Web Worker mapy (#1348): z přehledu města (overview.bin) a obrysů budov (lod.bin) kreslí dlaždice mapy jako vektory.
// Hlavní vlákno dostane hotovou ImageBitmap; minimapa ani velká mapa tak při posunu nic nerasterizují.
import { decodeLod, decodeOverview, unpackWorld } from '../data/worldCodec.mjs';
import { fetchIdleBytes } from '../data/idleFetch';
import type { AreaRec, LodBuilding, RailRec, RoadRec } from '../data/types';
import { TILE_PX, tileMetres, type TileId } from './mapGrid';
import { MAP_COLORS, type MapTheme } from './mapStyle';

export type MapRequest = { t: 'init'; dataUrl: string } | { t: 'tile'; key: string; theme: MapTheme; tile: TileId };
export type MapReply = { t: 'ready' } | { t: 'error'; message: string } | { t: 'tile'; key: string; bitmap: ImageBitmap };

const CELL = 512;
/** Prostorový index po 512 m: dlaždice prochází jen prvky, které do ní zasahují. */
class Bins<T extends { p: ArrayLike<number> }> {
  private cells = new Map<string, number[]>();
  constructor(private items: T[], pad: (item: T) => number) {
    items.forEach((item, n) => {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let i = 0; i < item.p.length; i += 2) {
        const x = item.p[i], z = item.p[i + 1];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      const e = pad(item);
      for (let j = Math.floor((z0 - e) / CELL); j <= Math.floor((z1 + e) / CELL); j++)
        for (let i = Math.floor((x0 - e) / CELL); i <= Math.floor((x1 + e) / CELL); i++) {
          const key = `${i},${j}`, cell = this.cells.get(key);
          if (cell) cell.push(n); else this.cells.set(key, [n]);
        }
    });
  }
  query(x0: number, z0: number, size: number): T[] {
    const found = new Set<number>();
    for (let j = Math.floor(z0 / CELL); j <= Math.floor((z0 + size) / CELL); j++)
      for (let i = Math.floor(x0 / CELL); i <= Math.floor((x0 + size) / CELL); i++)
        for (const n of this.cells.get(`${i},${j}`) ?? []) found.add(n);
    return [...found].sort((a, b) => a - b).map(n => this.items[n]);
  }
}

// velké plochy dolů, drobné nahoru; voda až po zeleni
const ORDER = ['industrial', 'brownfield', 'construction', 'railway', 'allotments', 'grass', 'park', 'cemetery', 'orchard', 'forest', 'scrub',
  'vineyard', 'square', 'parking_gravel', 'parking', 'pitch', 'pitch_turf', 'pitch_clay', 'pitch_hard', 'pitch_sand', 'pitch_rubber', 'playground', 'flowerbed', 'water'];
const FOOT = new Set(['footway', 'path', 'steps', 'track', 'bridleway', 'cycleway', 'crossing', 'corridor']);
const LOCAL = new Set(['service', 'service_minor', 'pedestrian', 'living_street', 'busway']);
const MAIN = /^(motorway|trunk|primary|secondary)/;
/** pořadí: pěšina, místní, ulice, hlavní tah */
const rank = (t: string): number => FOOT.has(t) ? 0 : LOCAL.has(t) ? 1 : MAIN.test(t) ? 3 : 2;

type Ctx = OffscreenCanvasRenderingContext2D;
let areas: Bins<AreaRec>, roads: Bins<RoadRec>, rails: Bins<RailRec>, buildings: Bins<LodBuilding>;

function trace(g: Ctx, p: ArrayLike<number>, close: boolean): void {
  g.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
  if (close) g.closePath();
}

function paint(theme: MapTheme, tile: TileId): ImageBitmap {
  const canvas = new OffscreenCanvas(TILE_PX, TILE_PX), g = canvas.getContext('2d')!;
  const c = MAP_COLORS[theme], size = tileMetres(tile.level), x0 = tile.i * size, z0 = tile.j * size, mpp = size / TILE_PX;
  g.fillStyle = c.ground; g.fillRect(0, 0, TILE_PX, TILE_PX);
  g.setTransform(1 / mpp, 0, 0, 1 / mpp, -x0 / mpp, -z0 / mpp);
  g.lineCap = g.lineJoin = 'round';

  const byKind = new Map<string, AreaRec[]>();
  for (const a of areas.query(x0, z0, size)) { const list = byKind.get(a.k); if (list) list.push(a); else byKind.set(a.k, [a]); }
  for (const kind of ORDER) {
    const color = kind === 'water' ? c.water : c.area[kind];
    for (const a of byKind.get(kind) ?? []) {
      g.beginPath();
      trace(g, a.p, true);
      for (const hole of a.holes ?? []) trace(g, hole, true);
      g.fillStyle = color; g.fill('evenodd');
      // sousední plochy z OSM se nedotýkají přesně; tenká linka stejné barvy zavře spáry
      if (kind === 'water') { g.strokeStyle = color; g.lineWidth = mpp; g.stroke(); }
    }
  }

  const list = roads.query(x0, z0, size).filter(r => !r.tunnel || r.bp);
  const groups: RoadRec[][] = [[], [], [], []];
  for (const r of list) groups[rank(r.t)].push(r);
  const from = mpp >= 8 ? 2 : mpp >= 4 ? 1 : 0;
  const width = (r: RoadRec, k: number): number => Math.max([1, 1.4, mpp >= 8 ? 1 : 2.2, mpp >= 8 ? 2 : 3.2][k] * mpp, k === 0 ? Math.min(r.w, 2.5) : r.w);
  const line = (r: RoadRec, w: number): void => { g.lineWidth = w; g.beginPath(); trace(g, r.p, false); g.stroke(); };
  const strokeRoads = (set: RoadRec[][]): void => {
    for (let k = Math.max(1, from); k <= 3; k++) {
      if (mpp >= 8 && k < 3) continue;
      g.strokeStyle = k === 3 ? c.mainCasing : c.casing;
      for (const r of set[k]) line(r, width(r, k) + 2 * Math.max(mpp, .5));
    }
    for (let k = from; k <= 3; k++) {
      g.strokeStyle = k === 0 ? c.foot : k === 3 ? c.main : c.minor;
      for (const r of set[k]) line(r, width(r, k));
    }
  };
  strokeRoads(groups);

  if (mpp <= 8) {
    const railList = rails.query(x0, z0, size).filter(r => !r.tunnel && r.t !== 'subway');
    g.strokeStyle = c.rail; g.lineCap = 'butt';
    for (const tram of [true, false]) {
      if (tram && mpp > 1) continue;
      g.lineWidth = tram ? Math.max(mpp * .8, .5) : Math.max(mpp * 1.4, 1.2);
      g.beginPath();
      for (const r of railList) if ((r.t === 'tram') === tram) trace(g, r.p, false);
      g.stroke();
    }
    g.lineCap = 'round';
  }

  if (mpp <= 4) {
    g.beginPath();
    for (const b of buildings.query(x0, z0, size)) trace(g, b.p, true);
    g.fillStyle = c.building; g.fill();
    if (mpp <= 2) { g.strokeStyle = c.buildingEdge; g.lineWidth = Math.max(.6 * mpp, .35); g.stroke(); }
  }
  // mosty nad domy na nábřeží a ulice pod oblouky
  const bridges = groups.map(set => set.filter(r => r.bridge));
  if (bridges.some(set => set.length)) strokeRoads(bridges);
  return canvas.transferToImageBitmap();
}

const MAP_DATA_IDLE_MS = 15_000;
const post = (m: MapReply, transfer: Transferable[] = []): void => (self as unknown as Worker).postMessage(m, transfer);
async function load(dataUrl: string): Promise<void> {
  if (typeof OffscreenCanvas === 'undefined' || !new OffscreenCanvas(1, 1).getContext('2d')) throw new Error('OffscreenCanvas 2D není k dispozici');
  const [ov, lod] = await Promise.all(['overview.bin', 'lod.bin'].map(async file => {
    const res = await fetchIdleBytes(`${dataUrl}world/${file}`, { idleMs: MAP_DATA_IDLE_MS, label: file });
    if (!res.ok || !res.bytes) throw new Error(`${file}: HTTP ${res.status}`);
    return unpackWorld(res.bytes);
  }));
  const data = decodeOverview(ov);
  areas = new Bins(data.areas, () => 1);
  roads = new Bins(data.roads, r => r.w / 2 + 2);
  rails = new Bins(data.rails, () => 2);
  buildings = new Bins(decodeLod(lod).tiles.flatMap(t => t.buildings), () => 1);
}

self.onmessage = async (e: MessageEvent<MapRequest>) => {
  const m = e.data;
  try {
    if (m.t === 'init') { await load(m.dataUrl); post({ t: 'ready' }); return; }
    const bitmap = paint(m.theme, m.tile);
    post({ t: 'tile', key: m.key, bitmap }, [bitmap]);
  } catch (err) { post({ t: 'error', message: (err as Error).message }); }
};
