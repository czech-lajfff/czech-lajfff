import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { decodeIprTile } from '../../src/data/ipr3d';
import { buildTileGeometry, buildLodGeometry, markShopEdges, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { fitIprRoof } from '../../src/world/iprRoof';
import { bayCount, FLOOR_H, floorCount, packFacade } from '../../src/world/facade';
import { LAZANSKY, palaceLights } from '../../src/world/lazanskyPalace';
import { sampleHeight } from '../../src/world/heightfield';
import { drawnDoors } from '../../src/world/doorFronts';
import { openRooms } from '../../src/world/shopHours';
import { ringArea } from '../../src/core/util';
import { wallRuns } from '../../src/world/facade';
import SHOP_HOURS from '../../src/data/shopHours.json';
import { frontShops, openFronts, readShops } from '../../src/world/ultra/shopKinds';
import { DINING_PANE, frontRooms, openRoomFronts, roomShops } from '../../src/world/shopRooms';

function fixture() {
  const tile = decodeTile(readFileSync('public/data/world/t_-2_1.bin'));
  const rec = tile.buildings.find(b => b.id === LAZANSKY)!;
  const bytes = Uint8Array.from(readFileSync('public/data/ipr-3d/t_-2_1.bin')).buffer;
  const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const streetHeight = (x: number, z: number) => sampleHeight(terrain, x, z);
  const levels = Array.from({ length: rec.p.length / 2 }, (_, i) => streetHeight(rec.p[2 * i], rec.p[2 * i + 1]));
  const base = Math.min(...levels), iprRoof = fitIprRoof(rec, decodeIprTile(bytes, -2, 1).get(649)!, base)!;
  const palace: PlacedBuilding = { rec, base, top: Math.max(...levels) + rec.h, iprRoof, streetHeight };
  markShopEdges([palace], tile.pois.filter(p => p.x > -584 && p.x < -542 && p.z > 621 && p.z < 667));
  return { palace, iprRoof, streetHeight };
}

it('Palác Lažanských má tři patra, k řece 11 os a do Národní 9, vždy mezi trojdílnými okny', () => {
  const { palace, iprRoof } = fixture();
  const g = buildTileGeometry([palace], () => false)!;
  const river: number[] = [], street: number[] = [];
  for (let i = 0; i < g.position.length / 3; i++) {
    const [u, v, width, pack] = g.extra.subarray(4 * i, 4 * i + 4);
    if (width <= 0 || u !== 0 || Math.abs(v - 4 * FLOOR_H) > 0.001) continue;
    expect(pack).toBeCloseTo(packFacade(v, 2));
    expect(floorCount(v)).toBe(3);
    expect(g.position[3 * i + 1]).toBeCloseTo(iprRoof.eave);
    if (g.normal[3 * i] < -0.9) river.push(bayCount(width));
    if (g.normal[3 * i + 2] > 0.9) street.push(bayCount(width));
  }
  expect(river.sort()).toEqual([3, 3, 4, 7]);
  expect(street.sort()).toEqual([3, 3, 9]);
  expect(g.index.length / 3).toBeLessThan(2000);
});

it('ponechá světlo na chodníku, výkladce jsou nad soklem a nevznikne štít', () => {
  const { palace, streetHeight } = fixture();
  expect([...palace.shopEdges ?? []].sort()).toEqual([3, 6, 8]);
  expect(palace.shopPoints?.size).toBe(3);
  expect(palace.signPois).toBeUndefined();
  const g = buildTileGeometry([palace], () => false)!;
  const bits = new Set<number>();
  let panes = 0;
  for (let i = 0; i < g.position.length / 3; i++) {
    const [, v, mark, bit] = g.extra.subarray(4 * i, 4 * i + 4);
    if (mark !== DINING_PANE || v >= 0) continue;
    bits.add(bit);
    const [x, y, z] = g.position.subarray(3 * i, 3 * i + 3);
    const above = y - streetHeight(x, z);
    if (above > 0.4) expect(above).toBeGreaterThan(0.65);
    panes++;
  }
  expect(panes).toBe(20 * 4);
  expect(bits.size).toBe(20);
});

it('nabídka je u skutečných dveří i při výměně střechy', () => {
  const { palace } = fixture();
  for (const iprRoof of [palace.iprRoof, undefined]) {
    const doors = drawnDoors({ ...palace, iprRoof }).filter(d => d.nx < -0.9 || d.nz > 0.9);
    expect(doors).toHaveLength(3);
    expect(doors.some(d => Math.hypot(d.x + 581.36, d.z - 644.1) < 0.1)).toBe(true);
    for (const d of doors) {
      expect(Math.hypot(d.x + 582.81, d.z - 659.7)).toBeGreaterThan(1);
      expect(Math.hypot(d.x + 571.02, d.z - 666.65)).toBeGreaterThan(1);
    }
  }
});

it('vzdálená střecha zachová horní hranu zábradlí', () => {
  const { palace } = fixture();
  const near = buildTileGeometry([palace], () => false)!;
  const far = buildLodGeometry([{ b: palace.rec, tx: -2, tz: 1, base: palace.base }], undefined, true, new Map([[LAZANSKY, palace]]))!;
  const peak = (p: Float32Array) => Math.max(...p.filter((_, i) => i % 3 === 1));
  expect(peak(far.position)).toBeCloseTo(peak(near.position));
});

it('štuk má v každém patře stejnou výšku pro útlum lamp jako zeď za ním', () => {
  const { palace, iprRoof } = fixture();
  const g = buildTileGeometry([palace], () => false)!;
  // Spodní a horní vrchol jedné stěny z upper(), ve shaderu se mezi nimi interpoluje.
  const top = g.position.findIndex((y, j) => j % 3 === 1 && Math.abs(y - iprRoof.eave) < 0.001
    && g.extra[(j - 1) / 3 * 4 + 1] === Math.fround(4 * FLOOR_H) && g.extra[(j - 1) / 3 * 4 + 2] > 0);
  expect(top).toBeGreaterThan(3);
  const a = g.position[top - 3], b = g.position[top], k = (top - 1) / 3 * 4;
  const va = g.extra[k - 3], vb = g.extra[k + 1];
  expect(va).toBeCloseTo(FLOOR_H);
  const rows = [0, 0, 0];
  for (let i = 0; i < g.position.length / 3; i++) {
    const y = g.position[3 * i + 1];
    const [u, v, width] = g.extra.subarray(4 * i, 4 * i + 3);
    if (y <= a || y === b || width !== 0 || (u === 0 && v === -1)) continue;
    if (y > b) {
      expect(v).toBeCloseTo(y - palace.base, 4);
      continue;
    }
    const t = (y - a) / (b - a);
    expect(v).toBeCloseTo(va + (vb - va) * t, 4);
    rows[Math.min(2, Math.floor(3 * t))]++;
  }
  for (const n of rows) expect(n).toBeGreaterThan(30);
});

it('skla a záře na chodníku souhlasí i při otevření kavárny a zavření restaurace', () => {
  const { palace } = fixture(), p = palace.rec.p, runs = wallRuns(p);
  const { pois } = decodeTile(readFileSync('public/data/world/t_-2_1.bin'));
  const rooms = roomShops(pois, SHOP_HOURS['-2,1']);
  const table = readShops(JSON.parse(readFileSync('public/data/ultra/shops.json', 'utf8')));
  const fronts = [3, 6, 8].map(i => {
    const [ax, az, bx, bz] = p.slice(i * 2, i * 2 + 4);
    const scale = Math.sign(ringArea(p)) / Math.hypot(bx - ax, bz - az);
    const f = { ax, az, bx, bz, nx: (bz - az) * scale, nz: (ax - bx) * scale, start: runs.start[i], run: runs.len[i] };
    return { ...f, rooms: frontRooms(f, rooms) };
  });
  const g = buildTileGeometry([palace], () => false)!;
  const lights = palaceLights([g], fronts);
  for (const ultra of [false, true]) for (const hour of [8.05, 21, 23.05, 23.15]) {
    const now = [hour, 0] as const;
    const spans = fronts.map(f => ultra ? openFronts(f, frontShops(f, pois, table), now) : openRoomFronts(f, openRooms(now)));
    const mask = lights(f => spans[fronts.findIndex(v => v === f)]);
    if (hour === 21) expect(mask).toBe((1 << 20) - 1);
    if (ultra && hour === 8.05) expect(spans.map(row => row.length)).toEqual([1, 1, 0]);
    if (!ultra && hour > 23) expect(spans[2]).toHaveLength(0);
    for (let i = 0; i < g.position.length / 3; i++) {
      const [u, , mark, bit] = g.extra.subarray(4 * i, 4 * i + 4);
      if (mark !== DINING_PANE) continue;
      const [x, , z] = g.position.subarray(3 * i, 3 * i + 3);
      const river = g.normal[3 * i] < -0.9;
      const center = river ? z + u * g.normal[3 * i] : x - u * g.normal[3 * i + 2];
      const edge = !river ? 0 : center > 640.2 ? 1 : 2;
      const f = fronts[edge], clamped = river ? Math.max(f.bz, Math.min(center, f.az)) : Math.max(f.bx, Math.min(center, f.ax));
      const lit = spans[edge].some(v => river ? v.bz <= clamped && clamped <= v.az : v.bx <= clamped && clamped <= v.ax);
      expect(Boolean(mask & (1 << bit)), [ultra, hour, edge, bit].join('/')).toBe(lit);
    }
  }
});
