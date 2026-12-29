import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Scene, type Mesh } from 'three';
import { tileKey, tileOf } from '../../src/data/worldCodec.mjs';
import { GameTime } from '../../src/core/GameTime';
import type { StreetLamps } from '../../src/city/StreetLamps';
import { Collision } from '../../src/world/Collision';
import { Embankments, cutQuays, fitQuays, type Quays } from '../../src/world/embankment';
import type { LoadedTile, TileListener, WorldStream } from '../../src/world/WorldStream';
import { Bridges } from '../../src/world/Bridges';
import { mayBeGangway, planGangway, routeLength, type GangwaySite } from '../../src/world/gangways';
import { quayCrossing } from '../../src/world/promenades';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

/** Rovný břeh na x < 0, hladina 0, nábřeží 2 m. */
const site: GangwaySite = {
  bank: x => x < 0, ground: x => x < 0 ? 2 : -3, level: () => 0, fairway: () => false,
};
const route = (p: number[], id = 1) => ({ id, p, rail: false });

describe('přístavní můstek', () => {
  it('končí v délce z OSM, u břehu navazuje a na konci má ponton', () => {
    for (const p of [[3, 0, 12, 0], [12, 0, 3, 0]]) {
      const g = planGangway(route(p), 1.25, site)!;
      expect(g.p[0]).toBeLessThan(0);
      expect(g.p[0]).toBeGreaterThan(-1);
      expect(g.p.slice(-2)).toEqual([12, 0]);
      expect(g.heights[0]).toBeCloseTo(2.15);
      expect(g.heights.at(-1)).toBeCloseTo(1.1);
      expect(g.pontoon).toMatchObject({ ax: 12, bx: 15, ha: 1.1, hb: 1.1 });
    }
  });
  it('mimo vodu a mezi dvěma břehy nevzniká, do plavební dráhy ponton nesahá', () => {
    expect(planGangway(route([-9, 0, -2, 0]), 1.25, site)).toBeNull();
    expect(planGangway(route([-1, 0, 9, 0]), 1.25, { ...site, level: () => undefined })).toBeNull();
    expect(planGangway(route([-1, 0, 9, 0]), 1.25, { ...site, fairway: x => x > 11 })!.pontoon).toBeNull();
  });
  it('u botelu zůstává bez pontonu', () => {
    expect(planGangway(route([-1, 0, 9, 0], 475918303), 1.25, site)!.pontoon).toBeNull();
  });
  it('u zpevněného nábřeží začne na jeho hraně ve výšce dlažby a nepřekročí největší sklon', () => {
    // hrana nábřeží na x = 4: dlažba 1,3 m, potom vysoká zeď 6 m
    const at = (y: number, edge = 4): GangwaySite => ({ ...site, quay: (ax, _az, bx) => {
      const t = (edge - ax) / (bx - ax);
      return t >= 0 && t <= 1 ? { t, y } : null;
    } });
    const low = planGangway(route([1, 0, 12, 0]), 1.25, at(1.3))!, high = planGangway(route([1, 0, 12, 0]), 1.25, at(6))!;
    expect(low).toMatchObject({ atQuay: true });
    expect(low.p.map(v => +v.toFixed(6))).toEqual([4, 0, 12, 0]);
    expect(low.heights[0]).toBeCloseTo(1.3);
    // k vysoké zdi se můstek prodlouží nejvýš o 2 m
    expect(high.p.slice(-2)).toEqual([14, 0]);
    expect(high.heights[0]).toBeCloseTo(1.1 + 0.4 * 10);
    // plošina v OSM těsně u hrany: můstek má aspoň 1,5 m a ponton leží před zdí
    const tight = planGangway(route([1, 0, 4.2, 0]), 1.25, at(1.3))!;
    expect(tight.p[0]).toBeCloseTo(4);
    expect(tight.pontoon!.ax).toBeCloseTo(5.5);
  });
  it('mosty se jménem, vozovkou, kolejí i delší lávky vynechá', () => {
    expect(mayBeGangway(route([0, 0, 20, 0]))).toBe(true);
    expect(mayBeGangway(route([0, 0, 26, 0]))).toBe(false);
    expect(mayBeGangway({ ...route([0, 0, 20, 0]), name: 'Most' })).toBe(false);
    expect(mayBeGangway({ ...route([0, 0, 20, 0]), road: 6 })).toBe(false);
    expect(mayBeGangway({ ...route([0, 0, 20, 0]), rail: true })).toBe(false);
  });
});

describe('můstky ve vydaných datech', () => {
  let base: ReturnType<typeof decodeBase>, terrain: Terrain, bridges: Bridges, quays: Quays;
  const done = new Set<string>();
  const at = (id: number) => base.bridges.find(b => b.id === id)!.p;
  beforeAll(() => {
    base = decodeBase(readFileSync('public/data/world/base.bin'));
    const dmr = decodeTerrain(readFileSync('public/data/terrain.bin'));
    const water = new RiverMask(base.water, readRiver(), base.bbox);
    terrain = new Terrain(dmr, base.bbox, water, 1);
    quays = fitQuays(dmr, base.water, base.bridges);
    bridges = new Bridges(base, terrain);
    cutQuays(quays, terrain, bridges);
  }, 60_000);

  /** Skutečné krátké mosty s vlastním nájezdem na obou březích. */
  const OWN = new Set([28702005, 28702063, 38254384, 48056114, 102252345, 475918302]);

  it('žádný most do 25 m nepokračuje přes vodu dál než 5 m za konec z OSM', () => {
    const long: string[] = [];
    for (const b of base.bridges) {
      if (!b.bridge || b.tunnel || OWN.has(b.id) || routeLength(b.p) > 25) continue;
      const p = b.p, n = p.length;
      for (const [k, q] of [[0, 2], [n - 2, n - 4]]) {
        const l = Math.hypot(p[k] - p[q], p[k + 1] - p[q + 1]) || 1;
        // 1,6 m navíc je zaoblený konec kolizní desky.
        const x = p[k] + (p[k] - p[q]) / l * 6.6, z = p[k + 1] + (p[k + 1] - p[q + 1]) / l * 6.6;
        const other = base.bridges.some(o => {
          if (o === b || !o.bridge) return false;
          for (let i = 2; i < o.p.length; i += 2) {
            const dx = o.p[i] - o.p[i - 2], dz = o.p[i + 1] - o.p[i - 1];
            const t = Math.max(0, Math.min(1, ((x - o.p[i - 2]) * dx + (z - o.p[i - 1]) * dz) / (dx * dx + dz * dz || 1)));
            if (Math.hypot(x - o.p[i - 2] - dx * t, z - o.p[i - 1] - dz * t) < o.w / 2 + 6) return true;
          }
          return false;
        });
        if (!other && terrain.isWater(x, z) && bridges.deckAt(x, z) !== null) long.push(`${b.id}`);
      }
    }
    expect(long).toEqual([]);
  });

  it('lávka 485075832 vede souvisle od ostrova přes kamennou podestu a schody na nábřeží', () => {
    const p = at(485075832), n = p.length, l = Math.hypot(p[n - 2] - p[0], p[n - 1] - p[1]);
    const ux = (p[n - 2] - p[0]) / l, uz = (p[n - 1] - p[1]) / l;
    const river = base.water.find(w => w.id === 19221)!;
    const wall = quayCrossing(river, terrain, p[n - 2], p[n - 1], p[0] - ux * 2, p[1] - uz * 2);
    expect(wall?.wall).toBe(true);
    const span = l + 2, start = span - wall!.t * span + 0.15;
    for (let d = start; d <= l; d += 0.25) {
      const h = bridges.deckAt(p[0] + ux * d, p[1] + uz * d);
      expect(h, `${d.toFixed(2)} m`).not.toBeNull();
      expect(h! - terrain.waterLevelAt(p[0], p[1])).toBeGreaterThan(0.3);
    }
    expect(bridges.deckAt(p[0], p[1])).toBeNull();
    // V šířce schodiště je průchod v zábradlí nábřeží.
    expect(bridges.quayGates.some(g => Math.hypot(g.x + 877.29, g.z - 1245.39) < 0.2 && Math.abs(g.y - 6.41) < 0.05)).toBe(true);
  });

  it.each([141493836, 193272699, 193272700, 1183699440, 1184435802])('na můstek %i u zdi se dá sejít z chodníku a vrátit se', id => {
    const world = { base, onTileLoaded: [] as TileListener[], onTileUnloaded: [] as TileListener[] };
    const col = new Collision(terrain, bridges);
    const scene = new Scene();
    new Embankments(world as unknown as WorldStream, scene, col, { addFixed() {}, removeChunk() {} } as unknown as StreetLamps, new GameTime(), quays);
    const river = base.water.find(w => w.id === 19221)!, p = at(id), n = p.length;
    const gate = bridges.quayGates.map(g => ({ g, d: Math.min(...Array.from({ length: n / 2 }, (_, i) => Math.hypot(g.x - p[2 * i], g.z - p[2 * i + 1]))) }))
      .sort((a, b) => a.d - b.d)[0].g;
    // volný konec můstku leží dál od průchodu ve zdi
    const free = Math.hypot(p[0] - gate.x, p[1] - gate.z) > Math.hypot(p[n - 2] - gate.x, p[n - 1] - gate.z) ? 0 : n - 2;
    for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) {
      const [tx, tz] = tileOf(gate.x + x * 100, gate.z + z * 100);
      for (const load of new Set(world.onTileLoaded)) if (!done.has(`${id}:${tileKey(tx, tz)}`)) load({ key: tileKey(tx, tz) } as LoadedTile);
      done.add(`${id}:${tileKey(tx, tz)}`);
    }
    // Osa: 6 m za hranou zdi na chodníku → průchod → uzly OSM → ponton.
    const nodes = Array.from({ length: n / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
    if (free === 0) nodes.reverse();
    const first = nodes.slice(1).find(q => Math.hypot(q[0] - gate.x, q[1] - gate.z) > 1)!;
    const l = Math.hypot(gate.x - first[0], gate.z - first[1]), ux = (gate.x - first[0]) / l, uz = (gate.z - first[1]) / l;
    expect(quayCrossing(river, terrain, first[0], first[1], gate.x + ux, gate.z + uz)?.wall).toBe(true);
    const line = [[gate.x + ux * 6, gate.z + uz * 6], [gate.x, gate.z], ...nodes.slice(nodes.indexOf(first))];
    const samples = line.slice(1).flatMap(([bx, bz], i) => {
      const [ax, az] = line[i], m = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.1);
      return Array.from({ length: m }, (_, k) => [ax + (bx - ax) * (k + 1) / m, az + (bz - az) * (k + 1) / m]);
    });
    // koruna zdi končí u okraje ulice, dál se jde po ní
    let y = col.groundAt(line[0][0], line[0][1], 30).y;
    for (const way of [samples, [...samples].reverse()]) for (const [x, z] of way) {
      const g = col.groundAt(x, z, y);
      expect(g.water, `voda v ${x.toFixed(1)}, ${z.toFixed(1)}`).toBe(false);
      expect(Math.abs(g.y - y), `schod v ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThan(0.3);
      y = g.y;
      expect(col.resolve(x, z, 0.35, y).hit, `překážka v ${x.toFixed(1)}, ${z.toFixed(1)}`).toBe(false);
    }
    let steps = 0;
    // V celé šířce průchodu dlažba navazuje na desku do 3 cm a 1,5 m před ní je rovná.
    for (let o = -gate.half + 0.05; o < gate.half; o += 0.1) {
      const deck = bridges.deckAt(gate.x - uz * o - ux * 0.25, gate.z + ux * o - uz * 0.25)!;
      for (let d = 0.2; d <= 1.5; d += 0.1) {
        const floor = col.groundAt(gate.x - uz * o + ux * d, gate.z + ux * o + uz * d, deck).y;
        expect(Math.abs(floor - deck), `${o.toFixed(2)} m od osy, ${d.toFixed(1)} m před průchodem`).toBeLessThan(0.15);
        expect(Math.abs(floor - gate.y), `${o.toFixed(2)} m od osy, ${d.toFixed(1)} m před průchodem`).toBeLessThan(0.03);
      }
    }
    // Spáry dlažby drží jedno měřítko, v náběhu ani v lomu se neroztahují: metr v půdorysu je stejný díl vzoru.
    let checked = 0;
    for (const mesh of scene.children[0].children as Mesh[]) {
      const { position, normal, uv } = mesh.geometry.attributes, index = mesh.geometry.index!.array;
      for (let i = 0; i < index.length; i += 3) {
        const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
        if (Math.abs(normal.getY(a)) < 0.9 || Math.hypot(position.getX(a) - gate.x, position.getZ(a) - gate.z) > 8 || uv.getX(a) < 1) continue;
        const flat = Math.abs((position.getX(b) - position.getX(a)) * (position.getZ(c) - position.getZ(a)) - (position.getZ(b) - position.getZ(a)) * (position.getX(c) - position.getX(a)));
        const map = Math.abs((uv.getX(b) - uv.getX(a)) * (uv.getY(c) - uv.getY(a)) - (uv.getY(b) - uv.getY(a)) * (uv.getX(c) - uv.getX(a)));
        if (flat < 0.05) continue;
        checked++;
        expect(map / flat).toBeCloseTo(5 / 28, 2);
      }
    }
    expect(checked).toBeGreaterThan(20);
    // Celé okolí průchodu má jedinou soustavu vzoru, spáry se na uskočených dílech zdi nelámou.
    const near: [number, number, number, number][] = [];
    for (const mesh of scene.children[0].children as Mesh[]) {
      const { position, normal, uv } = mesh.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i) - gate.x, z = position.getZ(i) - gate.z;
        if (Math.abs(normal.getY(i)) > 0.9 && uv.getX(i) > 1 && Math.hypot(x, z) < 4.5) near.push([x, z, uv.getX(i) * 4, uv.getY(i) * 7 / 5]);
      }
    }
    expect(near.length).toBeGreaterThan(20);
    for (const p of near) for (const q of near) expect(Math.hypot(p[2] - q[2], p[3] - q[3])).toBeCloseTo(Math.hypot(p[0] - q[0], p[1] - q[1]), 2);
    // Ani v lomu nábřeží nemá dlažba kolem průchodu prohlubeň nebo schod.
    for (let x = -9; x <= 9; x += 0.1) for (let z = -9; z <= 9; z += 0.1) {
      const h = col.crownAt!(gate.x + x, gate.z + z, Infinity);
      for (const [i, j] of [[0.1, 0], [0, 0.1]]) {
        const next = col.crownAt!(gate.x + x + i, gate.z + z + j, Infinity);
        if (h !== undefined && next !== undefined) steps = Math.max(steps, Math.abs(next - h));
      }
    }
    expect(steps).toBeLessThan(0.1);
    // Zábradlí zdi po obou stranách navazuje na zábradlí můstku: mezerou by neprošla ani ruka.
    const crown = col.crownAt!(gate.x + ux * 0.5, gate.z + uz * 0.5, Infinity)!;
    for (const s of [-1, 1]) for (let o = gate.half; o < gate.half + 0.7; o += 0.1) {
      const touches = [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6].some(d =>
        col.resolve(gate.x - uz * s * o + ux * d, gate.z + ux * s * o + uz * d, 0.12, crown).hit);
      expect(touches, `mezera ${o.toFixed(1)} m od osy`).toBe(true);
    }
  });

  it('žádný můstek nenechá část trasy z OSM nad vodou bez desky', () => {
    // Část trasy pod dlažbou náplavky desku nemá: můstek začíná až na hraně nábřeží mezi ní a volným koncem.
    const river = base.water.find(w => w.id === 19221)!;
    const bare: string[] = [];
    for (const b of base.bridges) {
      if (!b.bridge || b.tunnel || !mayBeGangway({ id: b.id, p: b.p, name: b.name, rail: false })) continue;
      const p = b.p, n = p.length, mx = (p[0] + p[n - 2]) / 2, mz = (p[1] + p[n - 1]) / 2;
      if (!terrain.isWater(mx, mz) || terrain.heightAt(mx, mz) > terrain.waterLevelAt(mx, mz) - 0.5) continue;
      if (bridges.deckAt(mx, mz) !== null) continue;
      const free = [0, n - 2].filter(k => bridges.deckAt(p[k], p[k + 1]) !== null);
      const paved = free.length === 1 && free.every(k => {
        const l = Math.hypot(p[k] - mx, p[k + 1] - mz) || 1, reach = (l + 3) / l;
        return quayCrossing(river, terrain, mx, mz, mx + (p[k] - mx) * reach, mz + (p[k + 1] - mz) * reach) !== null;
      });
      if (!paved) bare.push(`${b.id}`);
    }
    expect(bare).toEqual([]);
  });

  // [cesta, konec z OSM na plošině: 0 začátek, 1 konec]
  it.each([[193272699, 0], [193272700, 1], [904269248, 0], [904269254, 0], [1287416020, 1], [1287416023, 1],
    [33773107, 1], [141493836, 0], [221434542, 1], [892245960, 0], [1550768489, 0]] as const)(
    'můstek %i vede od břehu na ponton a tam končí', (id, end) => {
      const p = at(id), n = p.length, k = end ? n - 2 : 0, q = end ? n - 4 : 2;
      const l = Math.hypot(p[k] - p[q], p[k + 1] - p[q + 1]);
      const ux = (p[k] - p[q]) / l, uz = (p[k + 1] - p[q + 1]) / l;
      const level = terrain.waterLevelAt(p[k], p[k + 1]);
      let last: number | null = null;
      // Nad dlažbou náplavky nebo za zdí deska není, začíná na jejich hraně.
      let from = -l;
      while (from < 0 && bridges.deckAt(p[k] + ux * from, p[k + 1] + uz * from) === null) from += 0.1;
      // Ke koruně vysoké zdi smí být můstek až o 2 m delší než v OSM, u hrany náplavky má aspoň 1,5 m.
      const longer = bridges.quayGates.some(g => Math.hypot(g.x - p[k], g.z - p[k + 1]) < 8) ? 2 : from > -1.5 ? 1.5 + from : 0;
      for (let d = from; d <= 2.9; d += 0.1) {
        const h = bridges.deckAt(p[k] + ux * d, p[k + 1] + uz * d);
        expect(h).not.toBeNull();
        if (last !== null) expect(Math.abs(h! - last)).toBeLessThan(0.1);
        last = h;
      }
      expect(last).toBeCloseTo(level + 1.1);
      expect(bridges.deckAt(p[k] + ux * (3.2 + longer), p[k + 1] + uz * (3.2 + longer))).toBeNull();
      // Zábradlí uzavírá čelo pontonu, po stranách z něj nejde sejít do vody.
      const crossed = (dx: number, dz: number) => bridges.walls.some(w => {
        const x = p[k] + ux * 1.5, z = p[k + 1] + uz * 1.5, ex = w.bx - w.ax, ez = w.bz - w.az;
        const det = dx * ez - dz * ex;
        if (Math.abs(det) < 1e-9 || w.top < level + 1.5) return false;
        const t = ((w.ax - x) * ez - (w.az - z) * ex) / det, u = ((w.ax - x) * dz - (w.az - z) * dx) / det;
        return t > 0 && t < 4 && u >= 0 && u <= 1;
      });
      expect(crossed(ux, uz)).toBe(true);
      expect(crossed(uz, -ux)).toBe(true);
      expect(crossed(-uz, ux)).toBe(true);
      expect(crossed(-ux, -uz)).toBe(false);
    });
});
